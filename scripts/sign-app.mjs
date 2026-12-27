// electron-builder afterPack hook. Both systems use the self-signed certificate in
// $DOGEAR_SIGNING_DIR, or ~/.config/dogear-signing, as written by scripts/create-signing-cert.sh.
import signMac from './sign-mac.mjs'
import { trustCertificate } from './sign-windows.mjs'

export default (context) =>
  context.electronPlatformName === 'darwin' ? signMac(context) : trustCertificate(context)
