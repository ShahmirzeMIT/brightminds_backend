import { env } from './config/env';
import { logger } from './config/logger';
import { createApp } from './app';
createApp().listen(env.PORT, () => logger.info(`BrightMinds API on :${env.PORT}`));
