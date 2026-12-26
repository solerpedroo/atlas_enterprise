import { z } from "zod";

// The production CSP disallows runtime compilation. Avoid even Zod's eval probe.
z.config({ jitless: true });
export { z };
