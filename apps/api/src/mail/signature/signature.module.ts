import { Module } from '@nestjs/common';
import { SignatureController } from './signature.controller';
import { SignatureService } from './signature.service';

// DSN-1/CMP-19. MailModule nhập module này.
@Module({ controllers: [SignatureController], providers: [SignatureService], exports: [SignatureService] })
export class SignatureModule {}
