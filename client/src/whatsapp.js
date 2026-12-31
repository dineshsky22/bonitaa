// Ready WhatsApp messages from the clinic. The lead's name is put in, the executive only taps Send.
// The texts are the clinic's own; change them here.

const CLINIC_ADDRESS = `Bonitaa Skin and Hair Care
51 A/2, 1st floor, Excel Fitness Centre
South by pass road
Opposite to passport office
Tirunelveli, Tamil Nadu - 627 005`;

export const WA_TEMPLATES = [
  {
    key: 'welcome',
    label: 'Welcome',
    text: (hi) => `${hi}
Thank you for contacting us.
We are happy to assist you with your skin & hair care needs.
Please let us know how we can help you today.
1️⃣ Skin Treatments 2️⃣ Hair Treatments 3️⃣ Skin & Hair Consultation 4️⃣ Appointment Booking
Your beauty, our priority! 💖`,
  },
  {
    key: 'review',
    label: 'Review call',
    text: (hi) => `${hi}
Thank you for visiting BONITAA SKIN & HAIR and choosing us for your first treatment session. ❤️ We hope you had a comfortable and pleasant experience at our clinic.`,
  },
  {
    key: 'reminder',
    label: 'Appointment reminder',
    text: (hi) => `${hi}
Greetings from BONITAA SKIN & HAIR ❤️
Your next treatment session is due!
To continue your treatment journey, kindly confirm your convenient date and time for the next appointment.
📅 Preferred Date:
⏰ Preferred Time:
We are looking forward to seeing you again!
Team BONITAA`,
  },
  {
    key: 'address',
    label: 'Clinic address',
    text: (hi) => `${hi}
Our clinic address:
${CLINIC_ADDRESS}`,
  },
];

/** "jilluu" -> "Hi Jilluu,"; no name -> "Hi,". */
export function greeting(name) {
  const n = String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return n ? `Hi ${n},` : 'Hi,';
}

// Phones open the WhatsApp app through wa.me. Computers open the WhatsApp desktop app directly
// (whatsapp://): going through wa.me there turns the emoji into "�".
const onPhone = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export function waLink(phone, text) {
  const t = text ? encodeURIComponent(text) : '';
  if (onPhone) return `https://wa.me/${phone}${t ? `?text=${t}` : ''}`;
  return `whatsapp://send?phone=${phone}${t ? `&text=${t}` : ''}`;
}

/** wa.me opens in a new tab; the whatsapp:// link needs no tab. */
export const waTarget = onPhone ? '_blank' : undefined;
