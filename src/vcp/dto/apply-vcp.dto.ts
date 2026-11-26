import {
  IsBoolean,
  IsInt,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ApplyVcpDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  firstName!: string;

  @Type(() => Number)
  @IsInt()
  @Min(16)
  @Max(80)
  age!: number;

  @IsString()
  @MinLength(8)
  @MaxLength(20)
  mobileWhatsapp!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  currentLocation!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  instagramId!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(300)
  @IsUrl({ require_protocol: true }, { message: 'Instagram profile link must be a valid URL' })
  instagramProfileLink!: string;

  @IsBoolean()
  brandCollaborationsBefore!: boolean;

  @IsBoolean()
  comfortableTryingOutfits!: boolean;

  @IsBoolean()
  comfortableHostingLive!: boolean;

  @IsBoolean()
  availableVisitStore!: boolean;
}
