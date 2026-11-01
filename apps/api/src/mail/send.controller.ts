import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { SendMailDto } from './send.dto';
import { SendService } from './send.service';

// DSN-1/API-76. SPEC-3/R-29: @Roles('alias').
@Roles('alias')
@Controller('api/mail')
export class SendController {
  constructor(private readonly sends: SendService) {}

  @Post('send')
  @HttpCode(200)
  send(@Req() request: object, @Body() body: SendMailDto): Promise<{ messageId: string }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.sends.send(session, body);
  }
}
