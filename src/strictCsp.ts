import { z } from 'zod';

/** Zod otherwise tries `new Function`, which the server's content policy blocks and Firefox reports. Import first. */
z.config({ jitless: true });
