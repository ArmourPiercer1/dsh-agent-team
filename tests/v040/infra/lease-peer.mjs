import { newHome } from '../support/home.mjs'
import { serve } from '../../../scripts/v040/ports.mjs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [id, requested] = process.argv.slice(2)
const home = await newHome('lease')
try {
  const service = await serve({ id, host: 'rc31', fixed: Number(requested) }, (req, res) => { res.end(id) })
  const stop = async () => {
    process.off('message', stop)
    process.off('disconnect', stop)
    const receipt = await service.close()
    await writeFile(join(home, 'lease.json'), JSON.stringify(receipt), { flag: 'wx' })
    if (process.connected) {
      process.send(receipt)
      process.disconnect()
    }
  }
  process.once('message', stop)
  process.once('disconnect', stop)
  process.send({ id, home, port: service.port })
} catch (error) {
  if (error.code !== 'NO_PORT') throw error
  process.send({ id, blocked: true })
  process.disconnect()
}
