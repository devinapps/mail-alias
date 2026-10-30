import { Controller, Get, Module, Param } from '@nestjs/common';
import { Roles } from '../../src/common/guards/roles.guard';

// Controller giả cho các tiền tố hộp thư chưa có controller thật (PLAN của mail, lịch, file, tài liệu, SSO thêm sau): cùng @Roles('alias') như bản thật.
@Roles('alias')
@Controller('api/mail')
class MailProbe {
  @Get('inbox')
  inbox() {
    return { secret: 'noi-dung-hop-thu' };
  }

  @Get('messages/:id')
  message(@Param('id') id: string) {
    return { secret: 'noi-dung-thu', id };
  }
}
@Roles('alias')
@Controller('api/calendar')
class CalendarProbe {
  @Get('events')
  events() {
    return { secret: 'lich' };
  }
}
@Roles('alias')
@Controller('api/files')
class FilesProbe {
  @Get()
  list() {
    return { secret: 'drive' };
  }
}
@Roles('alias')
@Controller('api/docs')
class DocsProbe {
  @Get()
  list() {
    return { secret: 'tai-lieu' };
  }
}
@Roles('alias')
@Controller('api/sso')
class SsoProbe {
  @Get('launch')
  launch() {
    return { secret: 'sso' };
  }
}

@Module({ controllers: [MailProbe, CalendarProbe, FilesProbe, DocsProbe, SsoProbe] })
export class MailboxProbesModule {}
