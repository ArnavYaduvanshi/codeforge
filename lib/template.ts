// Lookup table (Strategy-like): each Templates enum value maps to a starter
// folder on disk. Paths are relative to the project root (process.cwd()).
export const STARTERS_ROOT = "starters/starters-main";

export const templatePaths = {
  REACT: `${STARTERS_ROOT}/react-ts`,
  NEXTJS: `${STARTERS_ROOT}/nextjs`,
  EXPRESS: `${STARTERS_ROOT}/express-simple`,
  VUE: `${STARTERS_ROOT}/vue`,
  HONO: `${STARTERS_ROOT}/hono-nodejs-starter`,
  ANGULAR: `${STARTERS_ROOT}/angular`,
} as const;

export type TemplateKey = keyof typeof templatePaths;

export const TEMPLATE_KEYS = Object.keys(templatePaths) as TemplateKey[];
