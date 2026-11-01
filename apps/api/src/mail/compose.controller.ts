import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { IsolatedObject } from '../common/guards/alias-isolation.guard';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { COMPOSE_MODES, type ComposeMode, type ComposePrefill, ComposePrefillService } from './compose-prefill';
import { MAIL_OBJECT } from './mail-ownership.lookup';

// Query của API-77: `mode` bắt buộc, ba giá trị; sai hay thiếu là 400 từ ValidationPipe.
export class ComposeQueryDto {
  @IsIn(COMPOSE_MODES)
  mode!: ComposeMode;
}

// DSN-1/API-77. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho guard tra sở hữu thư trước handler (404 cùng thân với id lạ). SPEC-3/R-29: @Roles('alias').
@Roles('alias')
@Controller('api/mail')
export class ComposeController {
  constructor(private readonly prefills: ComposePrefillService) {}

  @IsolatedObject(MAIL_OBJECT.message, 'messageId')
  @Get('messages/:messageId/compose')
  compose(@Req() request: object, @Param('messageId') messageId: string, @Query() { mode }: ComposeQueryDto): Promise<ComposePrefill> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.prefills.prefill(session, messageId, mode);
  }
}
