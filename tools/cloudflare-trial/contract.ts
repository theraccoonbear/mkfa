// What the Worker of the trial and its client have to agree on.
export const NAME = 'mkfa-trial';
/** The live log of Cloudflare hides headers with "secret" in their name. */
export const SECRET_HEADER = 'x-trial-secret';
/** All requests of one deployment. Kept by one object, so that it holds everywhere. */
export const MOST_REQUESTS = 3000;
