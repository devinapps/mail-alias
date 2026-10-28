import 'reflect-metadata';
import { Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AppModule } from './app.module';

@Injectable()
class Dependency {}

@Injectable()
class Consumer {
  constructor(readonly dependency: Dependency) {}
}

@Module({ imports: [AppModule], providers: [Dependency, Consumer] })
class ProbeModule {}

describe('khởi động api', () => {
  it('AppModule rỗng khởi động được', async () => {
    const context = await NestFactory.createApplicationContext(AppModule, { logger: false });
    await context.close();
  });

  it('decorator metadata chạy qua SWC: provider được tiêm theo kiểu của tham số constructor', async () => {
    const context = await NestFactory.createApplicationContext(ProbeModule, { logger: false });
    expect(context.get(Consumer).dependency).toBeInstanceOf(Dependency);
    await context.close();
  });
});
