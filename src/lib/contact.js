import { whatsappLink } from './calc/messages.js';

// The public phone number already used by the legal pages and MoMo details.
export const METPORTAL_PHONE = '0541122652';

// Use a pre-filled message so visitors can ask for help without copying text.
export const SUPPORT_WHATSAPP_URL = whatsappLink(
  METPORTAL_PHONE,
  'Hello METPORTAL support, I need help with my school account.',
);
