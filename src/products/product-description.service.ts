import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../redis/redis.service';
import { GenerateProductDescriptionDto } from './dto/generate-product-description.dto';

export const DESCRIPTION_UNAVAILABLE =
  'Cannot generate a description at the moment. Please type your own description.';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const DEFAULT_DAILY_LIMIT = 15;
const MAX_IMAGE_BYTES = 450_000;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

type GeminiPart = {
  text?: string;
  inlineData?: { mimeType: string; data: string };
};

@Injectable()
export class ProductDescriptionService {
  private readonly logger = new Logger(ProductDescriptionService.name);
  private readonly memoryCounts = new Map<string, number>();

  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService,
  ) {}

  async generate(
    sellerUserId: string,
    dto: GenerateProductDescriptionDto,
  ): Promise<{ description: string }> {
    const name = dto.name?.trim();
    if (!name) {
      throw new HttpException('Product name is required', HttpStatus.BAD_REQUEST);
    }

    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey) {
      this.logger.warn('GEMINI_API_KEY is not set');
      throw this.unavailable();
    }

    await this.enforceDailyLimit(sellerUserId);

    const image = this.readImage(dto);
    const prompt = this.buildPrompt(dto, Boolean(image));
    const models = this.models();

    for (const model of models) {
      try {
        const description = await this.callGemini(apiKey, model, prompt, image);
        if (description) return { description };
      } catch (error) {
        if (error instanceof HttpException) throw error;
        this.logger.warn(
          `Gemini ${model} failed: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      }
    }

    throw this.unavailable();
  }

  private models(): string[] {
    const primary =
      this.config.get<string>('GEMINI_MODEL')?.trim() || DEFAULT_MODEL;
    const fallback =
      this.config.get<string>('GEMINI_FALLBACK_MODEL')?.trim() ||
      DEFAULT_FALLBACK_MODEL;
    return [...new Set([primary, fallback].filter(Boolean))];
  }

  private async enforceDailyLimit(sellerUserId: string): Promise<void> {
    const limit = Number(
      this.config.get<string>('GEMINI_DAILY_LIMIT_PER_SELLER') ??
        DEFAULT_DAILY_LIMIT,
    );
    const cap = Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_DAILY_LIMIT;
    const day = new Date().toISOString().slice(0, 10);
    const key = `ai:product-description:${sellerUserId}:${day}`;

    let count = 0;
    try {
      count = await this.redis.incr(key);
      if (count === 1) await this.redis.expire(key, 60 * 60 * 48);
    } catch {
      count = (this.memoryCounts.get(key) ?? 0) + 1;
      this.memoryCounts.set(key, count);
    }

    if (count > cap) throw this.unavailable();
  }

  private readImage(
    dto: GenerateProductDescriptionDto,
  ): { mimeType: string; data: string } | null {
    const data = dto.imageBase64?.replace(/\s/g, '') ?? '';
    if (!data) return null;
    const mimeType = (dto.imageMimeType || 'image/jpeg').toLowerCase();
    if (!ALLOWED_MIME.has(mimeType)) {
      throw new HttpException('Unsupported image type', HttpStatus.BAD_REQUEST);
    }
    let bytes = 0;
    try {
      bytes = Buffer.from(data, 'base64').length;
    } catch {
      throw new HttpException('Invalid image data', HttpStatus.BAD_REQUEST);
    }
    if (bytes <= 0 || bytes > MAX_IMAGE_BYTES) {
      throw new HttpException('Image is too large', HttpStatus.BAD_REQUEST);
    }
    return { mimeType, data };
  }

  private buildPrompt(
    dto: GenerateProductDescriptionDto,
    hasImage: boolean,
  ): string {
    const lines = [
      `Product name: ${dto.name.trim()}`,
      dto.categoryName?.trim() ? `Category: ${dto.categoryName.trim()}` : null,
      dto.brand?.trim() ? `Brand: ${dto.brand.trim()}` : null,
      dto.materialComposition?.trim()
        ? `Material: ${[dto.materialComposition, dto.materialCompositionSubtype].filter(Boolean).join(', ')}`
        : null,
      dto.fabricType?.trim()
        ? `Fabric: ${[dto.fabricType, dto.fabricTypeSubtype].filter(Boolean).join(', ')}`
        : null,
      dto.textileTradition?.trim()
        ? `Textile: ${[dto.textileTradition, dto.textileTraditionSubtype].filter(Boolean).join(', ')}`
        : null,
      dto.suitableForOccasion?.trim()
        ? `Suitable for occasion: ${dto.suitableForOccasion.trim()}`
        : null,
      dto.electronicsSpecsLine?.trim()
        ? `Specs: ${dto.electronicsSpecsLine.trim()}`
        : null,
    ].filter(Boolean);

    return [
      'Write a short product description for an Indian live-shopping listing.',
      'Use only the facts below and what is clearly visible in the photo.',
      'Do not invent discounts, certifications, sizes, or claims that are not given.',
      'Write 70 to 110 words in plain English. No markdown, no title, no bullet list.',
      hasImage
        ? 'A product photo is attached. Mention visible colour, pattern, and style only if you can see them.'
        : 'No photo is attached. Describe the product from the listed facts only.',
      '',
      ...lines,
    ].join('\n');
  }

  private async callGemini(
    apiKey: string,
    model: string,
    prompt: string,
    image: { mimeType: string; data: string } | null,
  ): Promise<string | null> {
    const parts: GeminiPart[] = [{ text: prompt }];
    if (image) {
      parts.push({
        inlineData: { mimeType: image.mimeType, data: image.data },
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.6,
              maxOutputTokens: 280,
            },
          }),
          signal: controller.signal,
        },
      );

      if (response.status === 429 || response.status === 503) {
        this.logger.warn(`Gemini ${model} quota or unavailable (${response.status})`);
        return null;
      }
      if (response.status === 404) {
        this.logger.warn(`Gemini model ${model} was not found`);
        return null;
      }
      if (!response.ok) {
        const body = await response.text();
        this.logger.warn(
          `Gemini ${model} HTTP ${response.status}: ${body.slice(0, 180)}`,
        );
        return null;
      }

      const json = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = (json.candidates?.[0]?.content?.parts ?? [])
        .map((part) => part.text ?? '')
        .join(' ')
        .replace(/```/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return null;
      return text.slice(0, 2000);
    } finally {
      clearTimeout(timer);
    }
  }

  private unavailable(): HttpException {
    return new HttpException(
      DESCRIPTION_UNAVAILABLE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
