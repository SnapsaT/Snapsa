// SnapsaMyData.js — "My data" (Snapsa Decentralized Identity export).
// One signed-in user downloads everything the server holds about THEM, laid out collection by
// collection, with a plain reason for each and a 🚩 on anything that is not strictly needed.
// Passwords, tokens, keys and other people's private content are never included.
//
// Placed next to SnapServer.js. SnapServer.js does:
//   import { registerMyData } from './SnapsaMyData.js';
//   registerMyData(app, { mongoose, snapAuthRequired, decField, models: { ... } });

const SECRET_KEY = /password|^pass$|hash$|salt$|secret|token$|^pin$|^otp|privateKey|encryptedIdentity|identityIv|setupProof|^seed$/i;
const HIDDEN = '[hidden for your safety — stored, but never shown]';

// Field-level flags: a field name pattern -> why it is (or is not) needed.
const FIELD_FLAGS = [
  { re: /^(ip|ipAddress|lastIp)$/i,                       flag: true,  why: 'Your IP address. Only useful against abuse; not needed to run your account.' },
  { re: /^(userAgent|deviceId|fingerprint)$/i,            flag: true,  why: 'Identifies your phone or browser. Not needed to run your account.' },
  { re: /^(lastSeen|lastActive|lastOnline)$/i,            flag: true,  why: 'Shows when you were last online. Optional.' },
  { re: /^(lat|lng|latitude|longitude)$/i,                flag: true,  why: 'Exact map position. Only keep if you use location features.' },
  { re: /^(readAt|deliveredAt|listenedAt)$/i,             flag: true,  why: 'Read receipts. Lets the other person see when you read or listened. Optional.' },
  { re: /^(viewers|readers)$/i,                           flag: true,  why: 'A list of who viewed your content. Useful for you, but it is data about other people.' },
  { re: /^(accountNumber|bankName|branchCode|accountHolderName)$/i, flag: true, why: 'Bank details. Needed only to pay you out; should be removed after payout.' },
  { re: /^(countryCode|countryName|countrySource)$/i,     flag: false, why: 'Used for regional rules and pricing.' },
  { re: /^(workCompany|workPosition|workStart)$/i,        flag: false, why: 'Optional profile detail you chose to add.' },
];

// necessity: 'needed' (app breaks without it) | 'useful' (a feature uses it) | 'review' (🚩 question whether we need it)
function buildSections(M, uid) {
  const U = uid;
  return [
    { id: 'account', title: 'Your account', model: M.User ? 'User' : null, byId: U, necessity: 'needed',
      purpose: 'Your sign-in account.', why: 'Without it you could not log in.' },
    { id: 'identity', title: 'Your private identity (ZK)', model: 'SnapsaIdentity', byId: U, necessity: 'needed',
      purpose: 'The locked identity that proves it is you without sending a password.',
      why: 'Needed to sign you in. The secret parts are encrypted and never shown, even to you here.' },
    { id: 'profile', title: 'Your profile', model: 'SnapsaProfile', q: { userId: U }, necessity: 'needed',
      purpose: 'Username, bio, picture, privacy choices, inventory.', why: 'This is what other people see.' },
    { id: 'messages', title: 'Your messages', model: 'SnapsaMessage', q: { $or: [{ senderId: U }, { receiverId: U }], deletedForUserIds: { $ne: U } }, sort: { createdAt: -1 }, limit: 1000,
      necessity: 'review',
      purpose: 'Chats you sent and received.',
      why: 'Needed so chats sync and you can read them on any phone.',
      flagWhy: 'Message text is kept on the server in readable form (not end-to-end encrypted).' },
    { id: 'chatState', title: 'Chat settings (hidden / cleared)', model: 'SnapsaChatState', q: { userId: U }, necessity: 'useful', purpose: 'Which chats you hid or cleared.', why: 'Keeps cleared chats cleared.' },
    { id: 'ghost', title: 'Ghost Mode settings', model: 'SnapsaChatGhost', q: { userId: U }, necessity: 'useful', purpose: 'Chats where you turned Ghost Mode on.', why: 'Needed to make your messages vanish on time.' },
    { id: 'videos', title: 'Your videos', model: 'SnapsaVideo', q: { authorId: U }, sort: { createdAt: -1 }, limit: 500, necessity: 'needed', purpose: 'Videos you posted.', why: 'Your content.' },
    { id: 'posts', title: 'Your posts', model: 'SnapsaPost', q: { authorId: U }, sort: { createdAt: -1 }, limit: 500, necessity: 'needed', purpose: 'Posts you made.', why: 'Your content.' },
    { id: 'stories', title: 'Your stories', model: 'SnapsaStory', q: { authorId: U }, sort: { createdAt: -1 }, limit: 200, necessity: 'needed', purpose: 'Stories you posted.', why: 'Your content.' },
    { id: 'sounds', title: 'Sounds you uploaded', model: 'SnapsaSound', q: { uploaderId: U }, limit: 200, necessity: 'needed', purpose: 'Music/sounds you uploaded.', why: 'Your content.' },
    { id: 'saved', title: 'Videos you saved', model: 'SnapsaSavedVideo', q: { userId: U }, limit: 1000, necessity: 'useful', purpose: 'Your saved list.', why: 'Feature you use.' },
    { id: 'lives', title: 'Your live streams', model: 'SnapsaLive', q: { hostId: U }, limit: 100, necessity: 'useful', purpose: 'Streams you hosted.', why: 'Shows earnings and history.' },
    { id: 'follows', title: 'Who you follow', model: 'Follower', q: { followerId: U }, limit: 2000, necessity: 'needed', purpose: 'People you follow.', why: 'Builds your feed.' },
    { id: 'followers', title: 'Who follows you', model: 'Follower', q: { followingId: U }, limit: 2000, necessity: 'needed', purpose: 'People who follow you.', why: 'Shows your followers.' },
    { id: 'blocks', title: 'People you blocked', model: 'SnapsaBlock', q: { blockerId: U }, necessity: 'needed', purpose: 'Your block list.', why: 'Keeps them away from you.' },
    { id: 'hidden', title: 'People you hid', model: 'SnapsaHide', q: { userId: U }, necessity: 'useful', purpose: 'Accounts you hid.', why: 'Feature you use.' },
    { id: 'reports', title: 'Reports you made', model: 'SnapsaReport', q: { reporterId: U }, necessity: 'useful', purpose: 'Reports you sent to moderators.', why: 'Lets moderators follow up.',
      hideFields: ['snapshot'] },
    { id: 'coins', title: 'Coin history', model: 'SnapsaCoinLedger', q: { userId: U }, sort: { createdAt: -1 }, limit: 1000, necessity: 'needed', purpose: 'Every coin you earned or spent.', why: 'Money records must be kept.' },
    { id: 'tiers', title: 'Tier purchases', model: 'SnapsaTierPurchase', q: { buyerId: U }, necessity: 'needed', purpose: 'Tier payments.', why: 'Payment records must be kept.' },
    { id: 'purchases', title: 'Music purchases', model: 'SnapsaPurchase', q: { $or: [{ buyerId: U }, { sellerId: U }] }, necessity: 'needed', purpose: 'Tracks you bought or sold.', why: 'Payment records must be kept.' },
    { id: 'tvsubs', title: 'Channel subscriptions', model: 'SnapsaChannelSubscription', q: { subscriberId: U }, necessity: 'needed', purpose: 'Channels you pay for.', why: 'Payment records must be kept.' },
    { id: 'tvfollows', title: 'Channels you follow', model: 'SnapsaChannelFollow', q: { followerId: U }, necessity: 'useful', purpose: 'Channels you follow.', why: 'Feature you use.' },
    { id: 'products', title: 'Your shop products', model: 'SnapsaProduct', q: { sellerId: U }, necessity: 'needed', purpose: 'Products you listed.', why: 'Your shop.' },
    { id: 'leads', title: 'Shop enquiries', model: 'SnapsaProductLead', q: { $or: [{ buyerId: U }, { sellerId: U }] }, necessity: 'useful', purpose: 'Enquiries and sales on products.', why: 'Tracks commissions.' },
    { id: 'withdrawals', title: 'Payout requests', model: 'SnapsaWithdrawalRequest', q: { userId: U }, necessity: 'review',
      purpose: 'Cash-out requests and the bank details you gave.', why: 'Needed once, to pay you.',
      flagWhy: 'Bank details stay on file after payout. Consider deleting them once paid.' },
    { id: 'devices', title: 'Notification devices', model: 'SnapsaDeviceToken', q: { userId: U }, necessity: 'useful', purpose: 'Phones that receive your notifications.', why: 'Needed to send notifications. Remove by turning notifications off.' },
    { id: 'verify', title: 'Pink badge', model: 'SnapsaVerification', q: { userId: U }, necessity: 'useful', purpose: 'Your badge request and expiry date.', why: 'Shows your badge while it is active.' },
    { id: 'adlikes', title: 'Ads you liked', model: 'SnapsaAdLike', q: { userId: U }, limit: 1000, necessity: 'review', purpose: 'Ads you tapped like on.', why: 'Counts likes on an ad.',
      flagWhy: 'This builds a record of which ads interest you.' },
  ];
}

function clean(value, hideExtra, decField, notes, depth = 0) {
  if (value == null || depth > 6) return value;
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => clean(v, hideExtra, decField, notes, depth + 1));
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    if (typeof value.toHexString === 'function') return String(value);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '__v') continue;
      if (SECRET_KEY.test(k) || hideExtra.includes(k)) { out[k] = HIDDEN; continue; }
      const rule = FIELD_FLAGS.find((r) => r.re.test(k));
      if (rule && v != null && v !== '' && v !== false) notes.set(k, rule);
      let val = v;
      if (typeof v === 'string' && v.startsWith('enc:v1:') && decField) {
        try { val = decField(v); } catch { val = '[encrypted]'; }
      }
      out[k] = clean(val, hideExtra, decField, notes, depth + 1);
    }
    return out;
  }
  return value;
}

export function registerMyData(app, { mongoose, snapAuthRequired, decField, models = {} }) {
  const lastExport = new Map();

  app.get('/snapsa/my-data', snapAuthRequired, async (req, res) => {
    try {
      const uid = String(req.userId);
      const now = Date.now();
      if (now - (lastExport.get(uid) || 0) < 30 * 1000) return res.status(429).json({ error: 'Please wait a moment before downloading again.' });
      lastExport.set(uid, now);
      if (lastExport.size > 5000) lastExport.clear();

      const M = { ...mongoose.models, ...models };
      const oid = new mongoose.Types.ObjectId(uid);
      const isSnapsaIdentity = req.jwtPayload?.identityType === 'snapsa';
      const sections = [];
      let totalRecords = 0;
      let flagged = 0;

      for (const s of buildSections(M, oid)) {
        const model = s.model && M[s.model];
        if (!model) continue;
        if (s.id === 'account' && isSnapsaIdentity) continue;
        if (s.id === 'identity' && !isSnapsaIdentity) continue;
        let docs = [];
        let count = 0;
        try {
          if (s.byId) {
            const d = await model.findById(s.byId).lean();
            docs = d ? [d] : [];
            count = docs.length;
          } else {
            count = await model.countDocuments(s.q);
            let q = model.find(s.q);
            if (s.sort) q = q.sort(s.sort);
            docs = await q.limit(s.limit || 300).lean();
          }
        } catch { continue; }
        if (!count) continue;
        const notes = new Map();
        const records = docs.map((d) => clean(d, s.hideFields || [], decField, notes));
        const fieldNotes = [...notes.entries()].map(([field, r]) => ({ field, flag: r.flag, why: r.why }));
        const reviewFlag = s.necessity === 'review' || fieldNotes.some((f) => f.flag);
        if (reviewFlag) flagged++;
        totalRecords += count;
        sections.push({
          id: s.id, title: s.title, purpose: s.purpose, necessity: s.necessity, why: s.why,
          flag: reviewFlag, flagWhy: s.flagWhy || (fieldNotes.find((f) => f.flag)?.why || ''),
          fieldNotes, count, shown: records.length, truncated: count > records.length, records,
        });
      }

      // Reports ABOUT this user: only a count (the reporter stays private).
      try {
        if (M.SnapsaReport) {
          const n = await M.SnapsaReport.countDocuments({ targetUserId: oid });
          if (n) sections.push({ id: 'reportsAbout', title: 'Reports about you', purpose: 'How many times others reported you.', necessity: 'needed', why: 'Moderation. Who reported you stays private.', flag: false, flagWhy: '', fieldNotes: [], count: n, shown: 1, truncated: false, records: [{ reportsAboutYou: n }] });
        }
      } catch {}

      res.set('Cache-Control', 'no-store');
      res.json({
        generatedAt: new Date().toISOString(),
        userId: uid,
        summary: { sections: sections.length, records: totalRecords, flagged },
        legend: {
          needed: 'The app cannot work without this.',
          useful: 'A feature you use needs this.',
          review: '🚩 Worth questioning: it is kept, but may not be strictly necessary.',
        },
        notStoredAboutYou: [
          'Your password. Snapsa signs you in with a private identity, not a password.',
          'Secret keys, tokens and PINs are never exported.',
        ],
        alsoGoodToKnow: [
          'Anonymous visit counts (country, device type) are kept without your name or account.',
          'Our hosting provider keeps normal server logs that include IP addresses for a short time.',
        ],
        sections,
      });
    } catch (e) {
      console.error('[my-data]', e?.message);
      res.status(500).json({ error: 'Could not build your data copy.' });
    }
  });
}
