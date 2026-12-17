import { createServer } from 'vite'
import { createApp, settings } from './http.js'

const config = settings(process.env)
if (config.production) throw Error('Use npm start in production')
const vite = await createServer({
  server: {
    middlewareMode: true,
    ws: { host: '127.0.0.1', port: config.port + 1 },
  },
})
const app = createApp(config, (req, res) => vite.middlewares(req, res))
app.http.listen(config.port, '127.0.0.1', () =>
  console.log('FlashChat dev http://localhost:' + config.port),
)
process.once('SIGINT', () => void Promise.all([app.close(), vite.close()]))
