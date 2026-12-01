import { Module } from '@nestjs/common';
import { EventsController } from '../events/events.controller.js';
import { EventsService } from '../events/events.service.js';
import { EventImporter } from '../events/import/event-importer.service.js';
import { BarcodeScanner } from '../tickets/barcode-scanner.js';
import { ListingsController, MyListingsController } from './listings.controller.js';
import { ListingsQueries } from './listings.queries.js';
import { ListingsService } from './listings.service.js';

@Module({
  controllers: [EventsController, ListingsController, MyListingsController],
  providers: [EventsService, EventImporter, ListingsService, ListingsQueries, BarcodeScanner],
  exports: [ListingsQueries],
})
export class ListingsModule {}
