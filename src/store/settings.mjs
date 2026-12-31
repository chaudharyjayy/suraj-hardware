// Shop settings and delivery zones.
import { requireThat } from '../domain/errors.mjs'
import { str, num, pinCode } from '../domain/validators.mjs'

const FIELDS = ['pickupAddress', 'pickupHours', 'shopContact', 'whatsappNumber', 'policyDelivery', 'policyReturns', 'policyPrivacy']
const DEFAULTS = Object.freeze({
  ...Object.fromEntries(FIELDS.map(key => [key, ''])),
  pickupAddress: 'DY Patil College Road, Pune 411047',
  gstVerified: false,
  demo: true,
})

export function createSettings({ get, all, put, remove }) {
  const settings = () => ({ ...DEFAULTS, ...(get('config', 'shop') ?? {}) })

  const routes = [
    {
      method: 'GET',
      path: '/config',
      handler: () => {
        const { gstVerified, ...config } = settings()
        return config
      },
    },
    {
      method: 'GET',
      path: '/staff/setup',
      handler: () => ({ settings: settings(), zones: all('zone') }),
    },
    {
      method: 'POST',
      path: '/staff/setup',
      handler: ({ body }) => {
        const config = settings()
        for (const key of FIELDS) {
          if (key in body) config[key] = str(body[key], key.startsWith('policy') ? 4000 : 300)
        }
        if (config.whatsappNumber) {
          requireThat(/^\+?\d{10,15}$/.test(config.whatsappNumber), 'Enter WhatsApp digits with country code.')
        }
        if ('gstVerified' in body) config.gstVerified = body.gstVerified === true
        return put('config', 'shop', config)
      },
    },
    {
      method: 'POST',
      path: '/staff/zones',
      handler: ({ body }) => {
        const pin = pinCode(body.pin)
        return put('zone', pin, {
          pin,
          city: str(body.city, 120, true),
          locality: str(body.locality, 120, true),
          fee: num(body.fee, 1),
          reference: str(body.reference, 240, true),
        })
      },
    },
    {
      method: 'DELETE',
      path: '/staff/zones/:pin',
      handler: ({ params }) => {
        remove('zone', pinCode(params.pin))
        return { ok: true }
      },
    },
  ]

  return { settings, routes }
}
