import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DESCRIPTION_UNAVAILABLE,
  ProductDescriptionService,
} from './product-description.service';
import { RedisService } from '../redis/redis.service';

describe('ProductDescriptionService', () => {
  const redis = {
    incr: jest.fn(),
    expire: jest.fn(),
  } as unknown as RedisService;

  function service(env: Record<string, string | undefined>) {
    const config = {
      get: (key: string) => env[key],
    } as unknown as ConfigService;
    return new ProductDescriptionService(config, redis);
  }

  beforeEach(() => {
    jest.resetAllMocks();
    (redis.incr as jest.Mock).mockResolvedValue(1);
    (redis.expire as jest.Mock).mockResolvedValue(undefined);
  });

  it('asks the seller to type a description when the Gemini key is missing', async () => {
    await expect(
      service({}).generate('seller-1', { name: 'Banarasi saree' }),
    ).rejects.toMatchObject({
      message: DESCRIPTION_UNAVAILABLE,
    });
  });

  it('falls back to the second model when the first is out of quota', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        text: async () => 'quota',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            { content: { parts: [{ text: 'A soft cotton kurta for daily wear.' }] } },
          ],
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await service({
      GEMINI_API_KEY: 'test-key',
    }).generate('seller-1', { name: 'Cotton kurta', categoryName: 'Kurtas' });

    expect(result.description).toBe('A soft cotton kurta for daily wear.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('gemini-3.5-flash-lite');
    expect(String(fetchMock.mock.calls[1][0])).toContain('gemini-3.1-flash-lite');
  });

  it('returns the unavailable message when every model is out of quota', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => 'quota',
    }) as unknown as typeof fetch;

    try {
      await service({ GEMINI_API_KEY: 'test-key' }).generate('seller-1', {
        name: 'Cotton kurta',
      });
      fail('expected generate to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).message).toBe(DESCRIPTION_UNAVAILABLE);
    }
  });
});
