import {
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class GenerateProductDescriptionDto {
  @IsString()
  @MaxLength(120)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  categoryName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  materialComposition?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  materialCompositionSubtype?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fabricType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  fabricTypeSubtype?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  textileTradition?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  textileTraditionSubtype?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  suitableForOccasion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  electronicsSpecsLine?: string;

  /** JPEG/PNG/WebP of the main product photo, already resized by the app. */
  @IsOptional()
  @IsString()
  @MaxLength(700_000)
  imageBase64?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  imageMimeType?: string;
}
