import { Module } from '@nestjs/common';
import { BookshopController } from './bookshop.controller';
import { BookshopService } from './bookshop.service';

@Module({
  controllers: [BookshopController],
  providers: [BookshopService],
  exports: [BookshopService],
})
export class BookshopModule {}
