import { seed, unseed } from './seed';

export default async function globalSetup() {
  const ids = await seed();
  process.env.E2E_FIXED_LISTING = ids.fixedId;
  process.env.E2E_AUCTION_LISTING = ids.auctionId;
  return async () => {
    await unseed();
  };
}
