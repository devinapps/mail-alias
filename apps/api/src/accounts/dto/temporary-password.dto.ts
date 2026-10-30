import { IsString } from 'class-validator';

// DSN-1/API-08: chỉ một trường; trường thừa bị ValidationPipe từ chối.
export class TemporaryPasswordDto {
  @IsString()
  temporaryPassword!: string;
}
