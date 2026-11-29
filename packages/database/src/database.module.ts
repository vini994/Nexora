import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { OutboxService } from './outbox.service';

@Global()
@Module({
  providers: [PrismaService, OutboxService],
  exports: [PrismaService, OutboxService],
})
export class DatabaseModule {}
