import { verifyHost } from '../probes/surfaces.mjs'

process.stdout.write(await verifyHost())
