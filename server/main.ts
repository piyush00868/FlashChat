import { fileURLToPath } from 'node:url'
import { createApp, settings } from './http.js'
import { staticAssets } from './static.js'

const config = settings(process.env)
const dir = fileURLToPath(new URL('../public/', import.meta.url))
const app = createApp(config, staticAssets(dir, config.origins))
app.http.listen(config.port, '0.0.0.0', () => console.log('FlashChat listening on port', config.port))
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void app.close())
