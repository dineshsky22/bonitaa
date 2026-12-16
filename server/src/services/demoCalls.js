// Sample calls with AI reports, to show the Call monitoring page before real recordings arrive.
// They belong to no lead (calls.demo_name holds the customer's name), so Leads, Pipeline and Meta are
// not touched. The sample executives are inactive: they cannot sign in and never get leads assigned.
import crypto from 'node:crypto';
import { q, one } from '../db.js';
import { istDateStr, istDayStart, addDays } from '../constants.js';

const EXECS = ['Priya', 'Karthik', 'Divya'];
const demoEmail = (name) => `${name.toLowerCase()}@sample.bonitaa`;
const DEMO_EXEC_SQL = `is_demo AND email LIKE '%@sample.bonitaa'`;

// [speaker, start, as spoken, English]; E = executive, C = customer. `follow` = follow-up in days from the call.
const REPORTS = [
  {
    name: 'Anitha K', exec: 0, sec: 252, follow: 1,
    report: {
      summary: 'Customer has had hair fall for about a year and asked about PRP. Priya explained the treatment and booked a consultation at the Tirunelveli clinic for tomorrow at 11 am.',
      tamil_summary: 'ஒரு வருடமாக முடி உதிர்வு. நாளை காலை 11 மணிக்கு ஆலோசனை பதிவு செய்யப்பட்டது.',
      customer_concern: 'Hair fall for one year, thinning at the front', treatment_interest: 'PRP for hair fall',
      objections: ['Asked whether PRP is painful'], outcome: 'appointment_booked', appointment: 'Tomorrow, 11:00 am, Tirunelveli clinic',
      next_action: 'Priya to send the clinic location and a reminder on WhatsApp', suggested_status: 'booked', customer_sentiment: 'positive',
      exec_score: 9, score_reason: 'Asked good questions, answered the doubt calmly and confirmed the day, time and branch.',
      did_well: ['Asked since when and what was tried before', 'Confirmed the appointment clearly'], to_improve: ['Could have asked about current medicines'], red_flags: [],
    },
    turns: [
      ['E', '0:02', 'வணக்கம், Bonitaa Skin and Hair Care-ல இருந்து Priya பேசுறேன்.', 'Hello, this is Priya from Bonitaa Skin and Hair Care.'],
      ['C', '0:07', 'ஆமா சொல்லுங்க, hair fall-க்கு form fill பண்ணிருந்தேன்.', 'Yes, I had filled the form for hair fall.'],
      ['E', '0:13', 'எவ்வளவு நாளா hair fall இருக்கு?', 'How long have you had hair fall?'],
      ['C', '0:17', 'ஒரு வருஷமா இருக்கு. PRP வலிக்குமா?', 'For about a year. Is PRP painful?'],
      ['E', '0:24', 'லேசா தான் இருக்கும், doctor பார்த்துட்டு explain பண்ணுவாங்க. நாளைக்கு 11 மணிக்கு வர முடியுமா?', 'Only slightly; the doctor will check and explain. Can you come tomorrow at 11?'],
      ['C', '0:36', 'சரி, நாளைக்கு வரேன்.', 'Okay, I will come tomorrow.'],
    ],
  },
  {
    name: 'Ramesh S', exec: 1, sec: 187, follow: 3,
    report: {
      summary: 'Customer is interested in laser hair removal but felt the cost was high and wants to discuss it at home. Karthik agreed to call back in three days.',
      tamil_summary: 'விலை அதிகம் என்று நினைக்கிறார். மூன்று நாட்களில் மீண்டும் அழைக்க வேண்டும்.',
      customer_concern: 'Wants permanent reduction of beard-line hair', treatment_interest: 'Laser hair removal',
      objections: ['Cost is high', 'Wants to ask family first'], outcome: 'price_concern', appointment: '',
      next_action: 'Karthik to call back and explain the number of sessions', suggested_status: 'callback', customer_sentiment: 'neutral',
      exec_score: 6, score_reason: 'Polite and clear, but did not offer a consultation when the customer hesitated on price.',
      did_well: ['Explained the treatment simply'], to_improve: ['Offer a consultation before discussing the full cost', 'Explain why several sessions are needed'], red_flags: [],
    },
    turns: [
      ['E', '0:01', 'வணக்கம் sir, Bonitaa-ல இருந்து Karthik. Laser hair removal பத்தி enquiry பண்ணிருந்தீங்க.', 'Hello sir, Karthik from Bonitaa. You had enquired about laser hair removal.'],
      ['C', '0:09', 'ஆமா, எவ்வளவு ஆகும்?', 'Yes, how much will it cost?'],
      ['E', '0:14', 'Area பொறுத்து மாறும், சில sessions தேவைப்படும்.', 'It depends on the area, and a few sessions are needed.'],
      ['C', '0:25', 'கொஞ்சம் அதிகமா இருக்கே. வீட்ல கேட்டுட்டு சொல்றேன்.', 'That seems a bit high. I will ask at home and tell you.'],
      ['E', '0:33', 'சரி sir, மூணு நாள் கழிச்சு call பண்றேன்.', 'Okay sir, I will call after three days.'],
    ],
  },
  {
    name: 'Lakshmi M', exec: 2, sec: 318, follow: 4,
    report: {
      summary: 'Customer has acne marks and a family function next month. She will visit the clinic this weekend after checking her work schedule.',
      tamil_summary: 'முகப்பரு தழும்புக்கு சிகிச்சை வேண்டும். இந்த வார இறுதியில் வருவதாக கூறினார்.',
      customer_concern: 'Acne marks on both cheeks, function next month', treatment_interest: 'Acne scar treatment',
      objections: ['Not sure about weekend timing'], outcome: 'will_visit_later', appointment: '',
      next_action: 'Divya to call before the weekend and fix a time', suggested_status: 'interested', customer_sentiment: 'positive',
      exec_score: 8, score_reason: 'Understood the need and the date of the function. A fixed time would have made it a 9.',
      did_well: ['Asked about the function date', 'Set realistic expectations'], to_improve: ['Suggest two exact time slots'], red_flags: [],
    },
    turns: [
      ['E', '0:02', 'வணக்கம் mam, Bonitaa-ல இருந்து Divya பேசுறேன்.', 'Hello ma’am, this is Divya from Bonitaa.'],
      ['C', '0:08', 'Pimple marks இருக்கு, அடுத்த மாசம் function இருக்கு.', 'I have pimple marks, and there is a function next month.'],
      ['E', '0:16', 'Doctor skin-ஐ பார்த்துட்டு எத்தனை sessions-னு சொல்லுவாங்க. Result ஒவ்வொருத்தருக்கும் மாறும்.', 'The doctor will look at your skin and say how many sessions. Results differ from person to person.'],
      ['C', '0:29', 'சரி, Saturday or Sunday வர try பண்றேன்.', 'Okay, I will try to come on Saturday or Sunday.'],
    ],
  },
  {
    name: 'Suresh R', exec: 1, sec: 146, follow: 1,
    report: {
      summary: 'Customer asked whether hair will definitely grow back. Karthik promised a 100% result, which the clinic cannot guarantee. The customer asked for more details.',
      tamil_summary: '100% முடி வளரும் என்று உறுதி கொடுக்கப்பட்டது. இது தவறு; மேலாளர் கவனிக்க வேண்டும்.',
      customer_concern: 'Bald patch at the crown', treatment_interest: 'GFC / hair transplant',
      objections: ['Wants proof of results'], outcome: 'needs_more_info', appointment: '',
      next_action: 'Manager to speak to Karthik; call the customer back with correct information', suggested_status: 'callback', customer_sentiment: 'neutral',
      exec_score: 3, score_reason: 'Guaranteed a medical result and did not suggest a doctor consultation.',
      did_well: ['Returned the enquiry quickly'], to_improve: ['Never guarantee a result', 'Suggest a doctor consultation'], red_flags: ['Promised a "100% result" to the customer'],
    },
    turns: [
      ['C', '0:10', 'Treatment பண்ணா கண்டிப்பா முடி வளருமா?', 'Will hair definitely grow if I take the treatment?'],
      ['E', '0:15', '100% வளரும் sir, guarantee.', 'It will grow 100% sir, guaranteed.'],
      ['C', '0:21', 'அப்படியா? Details அனுப்புங்க, பார்த்துட்டு சொல்றேன்.', 'Is that so? Send me the details, I will look and tell you.'],
    ],
  },
  {
    name: 'Kavya D', exec: 0, sec: 205, follow: 2,
    report: {
      summary: 'Customer wants treatment for pigmentation on the face. She was at work and asked for a call in the evening, two days from now.',
      tamil_summary: 'முகத்தில் கருமை பிரச்சனை. இரண்டு நாள் கழித்து மாலை அழைக்க சொன்னார்.',
      customer_concern: 'Dark patches on the cheeks for six months', treatment_interest: 'Pigmentation treatment',
      objections: ['Busy at work'], outcome: 'call_back', appointment: '',
      next_action: 'Priya to call after 6 pm', suggested_status: 'callback', customer_sentiment: 'positive',
      exec_score: 7, score_reason: 'Respected the customer’s time and fixed a clear call-back.',
      did_well: ['Polite', 'Agreed an exact call-back time'], to_improve: ['Send a short WhatsApp introduction after the call'], red_flags: [],
    },
    turns: [
      ['E', '0:02', 'வணக்கம் mam, Bonitaa-ல இருந்து Priya.', 'Hello ma’am, Priya from Bonitaa.'],
      ['C', '0:06', 'முகத்துல dark patches இருக்கு, ஆறு மாசமா. இப்போ office-ல இருக்கேன்.', 'I have dark patches on my face for six months. I am at the office now.'],
      ['E', '0:15', 'சரி mam, எப்போ call பண்ணலாம்?', 'Okay ma’am, when can I call?'],
      ['C', '0:19', 'ரெண்டு நாள் கழிச்சு, 6 மணிக்கு மேல.', 'After two days, after 6 pm.'],
    ],
  },
  {
    name: 'Vignesh P', exec: 2, sec: 96, follow: null,
    report: {
      summary: 'Customer said he filled the form by mistake and does not need any treatment now. Divya closed the call politely.',
      tamil_summary: 'தவறுதலாக form நிரப்பியதாக கூறினார். இப்போது சிகிச்சை தேவையில்லை.',
      customer_concern: '', treatment_interest: '', objections: [], outcome: 'not_interested', appointment: '',
      next_action: 'No action; mark the lead as not interested', suggested_status: 'not_interested', customer_sentiment: 'neutral',
      exec_score: 7, score_reason: 'Handled politely without pushing the customer.',
      did_well: ['Polite closing'], to_improve: ['Ask once if a family member needs help'], red_flags: [],
    },
    turns: [
      ['E', '0:02', 'வணக்கம் sir, Bonitaa-ல இருந்து Divya. Form fill பண்ணிருந்தீங்க.', 'Hello sir, Divya from Bonitaa. You had filled our form.'],
      ['C', '0:08', 'தெரியாம பண்ணிட்டேன், இப்போ வேண்டாம்.', 'I did it by mistake, I do not need it now.'],
      ['E', '0:14', 'பரவாயில்லை sir, நன்றி.', 'No problem sir, thank you.'],
    ],
  },
];
// Calls without a conversation: [customer, executive, outcome, returned]
const OTHERS = [
  ['Meena R', 0, 'not_connected', false],
  ['Gokul S', 1, 'not_connected', false],
  ['Revathi K', 2, 'missed', true],
  ['Hari M', 1, 'missed', false],
];

async function addCall(execs, c, at, i) {
  // Numbers starting with 5 are not Indian mobile numbers, so nobody is called by accident.
  const phone = `55500100${String(i).padStart(2, '0')}`;
  const r = c.report;
  const call = await one(
    `INSERT INTO calls (user_id, demo_name, phone, outcome, direction, duration_sec, returned, called_at, source, rec_status, ai_score, ai_outcome, red_flags)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'phone', $9, $10, $11, $12) RETURNING id`,
    [
      execs[c.exec], c.name, phone, r ? 'connected' : c.outcome, c.outcome === 'missed' ? 'incoming' : 'outgoing', c.sec || 0, !!c.returned, at,
      r ? 'done' : null, r?.exec_score ?? null, r?.outcome ?? null, r?.red_flags.length || 0,
    ]
  );
  if (!r) return;
  const report = { ...r, follow_up_date: c.follow ? addDays(istDateStr(at), c.follow) : '' };
  const transcript = {
    language: 'Tamil + English', note: 'Sample call (not a real recording)',
    turns: c.turns.map(([who, start, original, english]) => ({ speaker: who === 'E' ? 'Executive' : 'Customer', start, original, english })),
  };
  await q(
    `INSERT INTO call_recordings (call_id, status, language, transcript, report, stt_model, report_model, done_at)
     VALUES ($1, 'done', $2, $3, $4, 'sample', 'sample', $5)`,
    [call.id, transcript.language, JSON.stringify(transcript), JSON.stringify(report), at]
  );
}

/** Adds sample calls for today and the six days before. Running it again replaces them. */
export async function seedDemoCalls(now = new Date()) {
  await clearDemoCalls();
  const execs = [];
  for (const name of EXECS) {
    const u = await one(
      `INSERT INTO users (name, email, password_hash, role, is_demo, active, phone_synced_at, phone_permission, phone_recorder)
       VALUES ($1, $2, $3, 'executive', TRUE, FALSE, $4, TRUE, TRUE) RETURNING id`,
      [`${name} (sample)`, demoEmail(name), `disabled-${crypto.randomUUID()}`, now]
    );
    execs.push(u.id);
  }
  const others = OTHERS.map(([name, exec, outcome, returned]) => ({ name, exec, outcome, returned }));
  const mix = [REPORTS[5], others[0], REPORTS[2], REPORTS[3], others[2], REPORTS[1], others[1], REPORTS[4], others[3], REPORTS[0]];
  const today = istDateStr(now);
  let n = 0;
  for (let d = 6; d >= 0; d--) {
    const open = istDayStart(addDays(today, -d)).getTime() + 9.5 * 3600e3;
    // Today's calls all lie before now, however early the page is opened.
    const end = d ? open + 9 * 3600e3 : Math.min(now.getTime() - 5 * 60e3, open + 9 * 3600e3);
    const start = Math.min(open, end - 2 * 3600e3);
    const list = d ? mix.filter((_, i) => (i + d) % 4 !== 0) : mix;
    for (let i = 0; i < list.length; i++) {
      await addCall(execs, list[i], new Date(start + ((end - start) * i) / (list.length - 1)), mix.indexOf(list[i]) + 1);
      n++;
    }
  }
  return { calls: n };
}

export async function clearDemoCalls() {
  const calls = await q('DELETE FROM calls WHERE demo_name IS NOT NULL RETURNING id');
  await q(`DELETE FROM users WHERE ${DEMO_EXEC_SQL}`);
  return { calls: calls.length };
}

export async function demoCallsStatus() {
  const { n } = await one('SELECT count(*)::int AS n FROM calls WHERE demo_name IS NOT NULL');
  return { calls: n };
}
