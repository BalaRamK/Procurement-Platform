/**
 * The DoA approval route and the new navigation are switched on per deployment with DOA_ENABLED="true" at BUILD time
 * (see next.config.mjs). Unset, the site behaves exactly as before, so this code can ship without changing the live site.
 */
export const doaEnabled = () => process.env.NEXT_PUBLIC_DOA_ENABLED === "true";
