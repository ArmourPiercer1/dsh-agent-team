import { verifyGuardInstall } from './archive.mjs'

console.log('Guard installed', await verifyGuardInstall(true))
