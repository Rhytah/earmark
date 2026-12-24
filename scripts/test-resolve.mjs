// Lets `node --test` load app modules that import siblings without a file extension (as Vite allows).
import { register } from 'node:module'

register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context)
  } catch (err) {
    if (err?.code !== 'ERR_MODULE_NOT_FOUND' || !/^\\.{1,2}\\//.test(specifier) || /\\.[cm]?js$/.test(specifier)) throw err
    return next(specifier + '.js', context)
  }
}`),
  import.meta.url,
)
