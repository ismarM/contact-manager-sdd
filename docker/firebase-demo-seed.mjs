// Podatki za predstavitev na sklopu s PRAVIM Firebase (compose.firebase.yaml). Zažene se s storitvijo `seed-firebase`.
//
// 1. S servisnim računom (isti kot zaledje) poišče uporabnika SEED_EMAIL v Firebase Auth, mu potrdi e-naslov in po potrebi
//    nastavi prikazno ime. Uporabnik mora v Firebase že obstajati (geslo ostane nespremenjeno).
// 2. Zanj izda žeton po meri in ga zamenja za žeton ID (accounts:signInWithCustomToken) – gesla skript ne potrebuje.
// 3. Prek REST API registrira profil in ustvari skupino s ~300 kontakti z realističnimi, raznolikimi atributi.
//
// Ponoven zagon ne spremeni ničesar, če skupina z istim naslovom že obstaja. Brez odvisnosti (node:22-alpine).

import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API_URL = process.env.API_URL ?? 'http://backend:8080';
const EMAIL = (process.env.SEED_EMAIL ?? 'demouser@feri.si').trim().toLowerCase();
const DISPLAY_NAME = process.env.SEED_DISPLAY_NAME ?? 'Demo Uporabnik';
const CONTACT_COUNT = Number(process.env.SEED_CONTACTS ?? 300);
const GROUP_TITLE = 'Poslovni imenik';
const API_KEY = required('FIREBASE_API_KEY');
const PROJECT_ID = required('FIREBASE_PROJECT_ID');
const CREDENTIALS = JSON.parse(readFileSync(required('GOOGLE_APPLICATION_CREDENTIALS'), 'utf8'));
// Ključ API je lahko omejen na spletne strani; zahtevki zato nosijo izvor spletnega mesta.
const REFERER = `https://${process.env.SITE_ADDRESS || 'localhost'}/`;

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`manjka spremenljivka ${name}`);
  return value;
}

// ---------------------------------------------------------------------------------------------------------------------
// Firebase Auth (REST, servisni račun)

const b64url = (data) => Buffer.from(data).toString('base64url');

function signJwt(claims) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: CREDENTIALS.private_key_id }));
  const body = b64url(JSON.stringify(claims));
  const signature = createSign('RSA-SHA256').update(`${header}.${body}`).sign(CREDENTIALS.private_key, 'base64url');
  return `${header}.${body}.${signature}`;
}

async function call(url, init, what) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) throw new Error(`${what}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function adminAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt({
    iss: CREDENTIALS.client_email,
    scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion });
  return (await call('https://oauth2.googleapis.com/token', { method: 'POST', body }, 'OAuth servisnega računa'))
    .access_token;
}

async function prepareUser() {
  const token = await adminAccessToken();
  const admin = (op, body) =>
    call(
      `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:${op}`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      `Firebase accounts:${op}`,
    );

  const found = await admin('lookup', { email: [EMAIL] });
  const user = found?.users?.[0];
  if (!user) throw new Error(`uporabnik ${EMAIL} v Firebase Auth ne obstaja – najprej ga ustvari v konzoli Firebase`);
  if (user.disabled) throw new Error(`uporabnik ${EMAIL} je v Firebase Auth onemogočen`);

  const changes = {};
  if (!user.emailVerified) changes.emailVerified = true;
  if (!user.displayName) changes.displayName = DISPLAY_NAME;
  if (Object.keys(changes).length > 0) {
    await admin('update', { localId: user.localId, ...changes });
    console.log(`Firebase: ${EMAIL} posodobljen (${Object.keys(changes).join(', ')}).`);
  }
  return user.localId;
}

async function signInAs(uid) {
  const now = Math.floor(Date.now() / 1000);
  const customToken = signJwt({
    iss: CREDENTIALS.client_email,
    sub: CREDENTIALS.client_email,
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    uid,
  });
  const result = await call(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(API_KEY)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', referer: REFERER },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
    'Firebase signInWithCustomToken',
  );
  return result.idToken;
}

function client(token) {
  return (method, path, body) =>
    call(
      `${API_URL}${path}`,
      {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      `${method} ${path}`,
    );
}

// ---------------------------------------------------------------------------------------------------------------------
// Ustvarjanje podatkov (deterministično: isti zagon da iste kontakte)

let seed = 20261130;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (list) => list[Math.floor(random() * list.length)];
const chance = (p) => random() < p;
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const digits = (n) => Array.from({ length: n }, () => int(0, 9)).join('');
const pad = (n) => String(n).padStart(2, '0');

const MALE = ['Marko', 'Luka', 'Žiga', 'Matej', 'Rok', 'Jure', 'Blaž', 'Nejc', 'Gregor', 'Primož', 'Andrej', 'Tomaž',
  'Aleš', 'Jan', 'Miha', 'Domen', 'Simon', 'Anže', 'Uroš', 'Boštjan', 'Matjaž', 'Klemen', 'Tadej', 'Gašper', 'Jaka',
  'Peter', 'Janez', 'Franc', 'Igor', 'Dejan', 'Aljaž', 'Tim', 'Filip', 'David', 'Mitja', 'Robert', 'Sašo', 'Erik'];
const FEMALE = ['Nina', 'Eva', 'Špela', 'Tjaša', 'Maja', 'Urška', 'Petra', 'Mojca', 'Sara', 'Lea', 'Katja', 'Barbara',
  'Ana', 'Anja', 'Zala', 'Helena', 'Vesna', 'Tina', 'Mateja', 'Polona', 'Nataša', 'Jerneja', 'Alenka', 'Metka',
  'Tanja', 'Lucija', 'Ajda', 'Neža', 'Klara', 'Manca', 'Irena', 'Simona', 'Darja', 'Brigita', 'Kaja', 'Hana'];
const SURNAMES = ['Novak', 'Horvat', 'Kovačič', 'Krajnc', 'Zupančič', 'Potočnik', 'Kovač', 'Mlakar', 'Kos', 'Vidmar',
  'Golob', 'Turk', 'Božič', 'Kralj', 'Zupan', 'Bizjak', 'Hribar', 'Korošec', 'Rozman', 'Kotnik', 'Oblak', 'Petek',
  'Kolar', 'Kavčič', 'Šuštar', 'Žagar', 'Jereb', 'Erjavec', 'Lešnik', 'Kern', 'Pirc', 'Čeh', 'Zorko', 'Mohorič',
  'Kranjc', 'Furlan', 'Medved', 'Rupnik', 'Logar', 'Breznik', 'Ferk', 'Majcen', 'Sever', 'Jelen', 'Hočevar',
  'Koren', 'Tomažič', 'Bevc', 'Zajc', 'Kokalj', 'Vovk', 'Kuhar', 'Leskovar', 'Dolenc', 'Pavlič', 'Wagner'];
// Ženska oblika priimkov je enaka; nekaj tujih kontaktov ima svoja imena.
const FOREIGN = [
  { country: 'AT', first: ['Lukas', 'Anna', 'Florian', 'Sophie', 'Markus', 'Julia'], last: ['Gruber', 'Huber', 'Bauer', 'Wagner', 'Pichler'], phone: '+43', domain: 'at',
    places: [['Mariahilfer Straße', '1060', 'Wien'], ['Herrengasse', '8010', 'Graz'], ['Alter Platz', '9020', 'Klagenfurt']] },
  { country: 'DE', first: ['Jonas', 'Laura', 'Felix', 'Lena', 'Tobias', 'Sabine'], last: ['Müller', 'Schmidt', 'Schneider', 'Fischer', 'Weber'], phone: '+49', domain: 'de',
    places: [['Leopoldstraße', '80802', 'München'], ['Königstraße', '70173', 'Stuttgart'], ['Friedrichstraße', '10117', 'Berlin']] },
  { country: 'IT', first: ['Marco', 'Giulia', 'Luca', 'Chiara', 'Matteo', 'Francesca'], last: ['Rossi', 'Bianchi', 'Romano', 'Colombo', 'Ricci'], phone: '+39', domain: 'it',
    places: [['Via Roma', '34121', 'Trieste'], ['Corso Italia', '34170', 'Gorizia'], ['Via Mazzini', '33100', 'Udine']] },
  { country: 'HR', first: ['Ivan', 'Petra', 'Marko', 'Ivana', 'Josip', 'Martina'], last: ['Horvat', 'Kovačević', 'Babić', 'Marić', 'Jurić'], phone: '+385', domain: 'hr',
    places: [['Ilica', '10000', 'Zagreb'], ['Korzo', '51000', 'Rijeka'], ['Riva', '21000', 'Split']] },
];
const PLACES = [
  ['1000', 'Ljubljana', ['Slovenska cesta', 'Dunajska cesta', 'Celovška cesta', 'Tržaška cesta', 'Trubarjeva ulica', 'Linhartova cesta']],
  ['2000', 'Maribor', ['Partizanska cesta', 'Gosposka ulica', 'Koroška cesta', 'Ptujska cesta']],
  ['3000', 'Celje', ['Prešernova ulica', 'Mariborska cesta', 'Ljubljanska cesta']],
  ['4000', 'Kranj', ['Gorenjska cesta', 'Koroška cesta', 'Bleiweisova cesta']],
  ['5000', 'Nova Gorica', ['Kidričeva ulica', 'Erjavčeva ulica', 'Delpinova ulica']],
  ['6000', 'Koper', ['Pristaniška ulica', 'Ferrarska ulica', 'Kidričeva ulica']],
  ['8000', 'Novo mesto', ['Glavni trg', 'Seidlova cesta', 'Ljubljanska cesta']],
  ['9000', 'Murska Sobota', ['Slovenska ulica', 'Lendavska ulica']],
  ['1230', 'Domžale', ['Ljubljanska cesta', 'Cankarjeva ulica']],
  ['2250', 'Ptuj', ['Ormoška cesta', 'Potrčeva cesta']],
  ['3320', 'Velenje', ['Šaleška cesta', 'Kidričeva cesta']],
  ['4260', 'Bled', ['Ljubljanska cesta', 'Cesta svobode']],
];
const COMPANIES = [
  ['Kartoteka d.o.o.', 'kartoteka.si'], ['Alpska tehnologija d.o.o.', 'alptech.si'], ['Lipa svetovanje d.o.o.', 'lipa-svetovanje.si'],
  ['Mlin Kranj d.d.', 'mlinkranj.si'], ['Pekarna Mohorič s.p.', 'pekarna-mohoric.si'], ['Lesjak transport d.o.o.', 'lesjak-transport.si'],
  ['Triglav Software d.o.o.', 'triglavsoft.si'], ['Zelena energija d.o.o.', 'zelena-energija.si'], ['Gradbeništvo Kos d.o.o.', 'gradnje-kos.si'],
  ['Stranka d.d.', 'stranka.si'], ['Dobavitelj d.o.o.', 'dobavitelj.si'], ['Partner IT d.o.o.', 'partner.si'], ['Varnost plus d.o.o.', 'varnost.si'],
  ['Medicinski center Sava', 'mc-sava.si'], ['Univerza v Mariboru', 'um.si'], ['Občina Domžale', 'domzale.si'], ['Turizem Bled d.o.o.', 'turizem-bled.si'],
  ['Vinska klet Goriška Brda', 'klet-brda.si'], ['Računovodstvo Hribar s.p.', 'hribar-racunovodstvo.si'], ['Odvetniška pisarna Zupan', 'zupan-odvetniki.si'],
];
// [moška, ženska oblika]
const ROLES = [['Direktor', 'Direktorica'], ['Vodja prodaje', 'Vodja prodaje'], ['Komercialist', 'Komercialistka'],
  ['Projektni vodja', 'Projektna vodja'], ['Razvijalec', 'Razvijalka'], ['Višji razvijalec', 'Višja razvijalka'],
  ['Računovodja', 'Računovodkinja'], ['Kadrovnik', 'Kadrovnica'], ['Vodja nabave', 'Vodja nabave'],
  ['Tehnični svetovalec', 'Tehnična svetovalka'], ['Vodja marketinga', 'Vodja marketinga'], ['Asistent uprave', 'Asistentka uprave'],
  ['Skrbnik sistemov', 'Skrbnica sistemov'], ['Pravnik', 'Pravnica'], ['Oblikovalec', 'Oblikovalka'], ['Vodja podpore', 'Vodja podpore'],
  ['Analitik', 'Analitičarka'], ['Logist', 'Logistka']];
const DEPARTMENTS = ['Uprava', 'Prodaja', 'Razvoj', 'Finance', 'Kadri', 'Marketing', 'Podpora', 'Nabava', 'Logistika', 'Pravna služba'];
const TAGS = ['stranka', 'dobavitelj', 'partner', 'vip', 'novice-2026', 'povpraševanje', 'sejmi', 'konferenca', 'prijatelji',
  'družina', 'planinci', 'šola', 'zdravnik', 'servis', 'podizvajalec', 'bivši-sodelavec'];
const LANGUAGES = ['slovenščina', 'angleščina', 'nemščina', 'italijanščina', 'hrvaščina'];
const FOREIGN_LANGUAGE = { AT: 'nemščina', DE: 'nemščina', IT: 'italijanščina', HR: 'hrvaščina' };
const NOTES = [
  'Ključna stranka od 2021; letni sestanek v marcu.',
  'Raje komunicira po e-pošti, ne kliče pred 9. uro.',
  'Spoznala na sejmu MOS v Celju.',
  'Zanima ga nadgradnja na paket za 20 uporabnikov.',
  'Pogodba se izteče konec leta – pravočasno pripraviti ponudbo.',
  'Priporočil ga je Marko Novak.',
  'Dostava samo ob delavnikih med 8. in 14. uro.',
  'Na dopustu prve tri tedne avgusta.',
  'Govori tudi francosko.',
  'Plačilni rok 30 dni, doslej vedno točen.',
];

const ascii = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-zA-Z]/g, '').toLowerCase();
const attr = (key, value, type = 'OTHER') => ({ key, type, value });
const date = (fromYear, toYear) => `${int(fromYear, toYear)}-${pad(int(1, 12))}-${pad(int(1, 28))}`;
// Telefonske številke morajo prestati libphonenumber isValidNumber (zaledje, PhoneNormalizer): samo resnične
// predpone in dolžine; preverjeno z Googlovo knjižnico iste različice kot v zaledju.
const siPhone = () => `+386 ${pick(['30', '31', '40', '41', '51', '64', '68', '70', '71'])} ${digits(3)} ${digits(3)}`;
const siLandline = () => `+386 ${pick(['1', '2', '3', '4', '5', '7'])} ${int(2, 8)}${digits(2)} ${digits(2)} ${digits(2)}`;
const FOREIGN_PHONE = {
  AT: () => `+43 ${pick(['660', '664', '676', '699'])} ${digits(3)} ${digits(4)}`,
  DE: () => `+49 ${pick(['151', '160', '170', '171', '176'])} ${digits(4)} ${digits(4)}`,
  IT: () => `+39 ${pick(['320', '333', '338', '347', '348'])} ${digits(3)} ${digits(4)}`,
  HR: () => `+385 ${pick(['91', '92', '95', '98', '99'])} ${digits(3)} ${digits(4)}`,
};

function makeContact() {
  const foreign = chance(0.12) ? pick(FOREIGN) : null;
  const female = chance(0.5);
  const firstName = foreign ? pick(foreign.first) : pick(female ? FEMALE : MALE);
  const lastName = foreign ? pick(foreign.last) : pick(SURNAMES);
  const country = foreign ? foreign.country : 'SI';
  const business = chance(0.7);
  const [company, domain] = business
    ? foreign
      ? [`${lastName} ${pick(['GmbH', 'S.r.l.', 'd.o.o.', 'AG'])}`, `${ascii(lastName)}.${foreign.domain}`]
      : pick(COMPANIES)
    : [null, pick(['gmail.com', 'siol.net', 'outlook.com', 't-2.net', 'amis.net'])];

  const contact = { firstName, lastName, country, attributes: [], tags: [] };
  if (company) contact.company = company;
  if (chance(0.9)) contact.email = `${ascii(firstName)}.${ascii(lastName)}${business ? '' : digits(2)}@${domain}`;
  if (chance(0.8)) contact.phone = foreign ? FOREIGN_PHONE[country]() : siPhone();
  if (chance(0.65)) {
    if (foreign) {
      const [street, postalCode, city] = pick(foreign.places);
      contact.addressParts = { street: `${street} ${int(1, 120)}`, postalCode, city, country };
    } else {
      const [postalCode, city, streets] = pick(PLACES);
      contact.addressParts = { street: `${pick(streets)} ${int(1, 80)}`, postalCode, city, country };
    }
  }

  const a = contact.attributes;
  if (business) {
    if (chance(0.85)) a.push(attr('Funkcija', pick(ROLES)[female ? 1 : 0]));
    if (chance(0.5)) a.push(attr('Oddelek', pick(DEPARTMENTS)));
    if (chance(0.35)) a.push(attr('Službeni mobitel', siPhone(), 'PHONE'));
    if (chance(0.3)) a.push(attr('LinkedIn', `https://www.linkedin.com/in/${ascii(firstName)}-${ascii(lastName)}`, 'URL'));
    if (chance(0.25)) a.push(attr('Spletna stran', `https://www.${domain}`, 'URL'));
    if (chance(0.2)) a.push(attr('Stranka od', date(2012, 2026), 'DATE'));
    if (chance(0.15)) a.push(attr('Davčna številka', `SI${digits(8)}`));
    if (chance(0.15)) {
      const [postalCode, city, streets] = pick(PLACES);
      a.push({ key: 'Naslov dostave', type: 'ADDRESS', parts: { street: `${pick(streets)} ${int(1, 80)}`, postalCode, city, country: 'SI' } });
    }
  } else {
    if (chance(0.45)) a.push(attr('Rojstni dan', date(1950, 2008), 'DATE'));
    if (chance(0.2)) a.push(attr('Domači telefon', siLandline(), 'PHONE'));
    if (chance(0.15)) a.push(attr('Instagram', `https://www.instagram.com/${ascii(firstName)}.${ascii(lastName)}`, 'URL'));
  }
  if (foreign || chance(0.05)) a.push(attr('Jezik dopisovanja', foreign ? FOREIGN_LANGUAGE[country] : pick(LANGUAGES)));
  if (chance(0.2)) a.push(attr('Opombe', pick(NOTES), 'NOTES'));

  const tagCount = business ? int(0, 3) : int(0, 2);
  const pool = business ? TAGS.slice(0, 8).concat('podizvajalec', 'servis', 'bivši-sodelavec') : TAGS.slice(8);
  while (contact.tags.length < tagCount) {
    const tag = pick(pool);
    if (!contact.tags.includes(tag)) contact.tags.push(tag);
  }
  return contact;
}

// ---------------------------------------------------------------------------------------------------------------------

/**
 * Ustvari kontakt; če zaledje kljub vsemu zavrne posamezno polje (VALIDATION_FAILED), to polje izpusti in poskusi
 * znova, da en neveljaven podatek ne ustavi celotnega zagona.
 */
async function createContact(api, groupId, contact) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await api('POST', `/api/groups/${groupId}/contacts`, contact);
    } catch (error) {
      const match = /: 400 (\{.*\})$/s.exec(error.message);
      const body = match ? JSON.parse(match[1]) : null;
      if (body?.code !== 'VALIDATION_FAILED' || !body.errors?.length) throw error;
      const drop = new Set();
      for (const { field } of body.errors) {
        const attribute = /^attributes\[(\d+)\]/.exec(field);
        if (attribute) drop.add(Number(attribute[1]));
        else if (field.startsWith('addressParts')) delete contact.addressParts;
        else if (['phone', 'email', 'company', 'tags'].includes(field.split(/[.[]/)[0])) delete contact[field.split(/[.[]/)[0]];
        else throw error;
      }
      if (drop.size > 0) contact.attributes = contact.attributes.filter((_, i) => !drop.has(i));
      console.warn(`  ${contact.firstName} ${contact.lastName}: izpuščeno ${body.errors.map((e) => e.field).join(', ')}`);
    }
  }
  throw new Error(`kontakta ${contact.firstName} ${contact.lastName} ni bilo mogoče ustvariti`);
}

async function main() {
  const uid = await prepareUser();
  const api = client(await signInAs(uid));
  await api('PUT', '/api/me', { language: 'sl', theme: null });

  // Nadaljevanje: obstoječa skupina (npr. po prekinjenem zagonu) se dopolni do CONTACT_COUNT kontaktov.
  const found = await api('GET', `/api/groups?q=${encodeURIComponent(GROUP_TITLE)}&page=0&size=50`);
  let group = found.items.find((g) => g.title === GROUP_TITLE && g.role === 'OWNER');
  if (!group) {
    group = await api('POST', '/api/groups', {
      title: GROUP_TITLE,
      description: 'Stranke, partnerji, dobavitelji in osebni kontakti',
      color: 'tinta',
    });
  }

  const existing = new Set();
  for (let page = 0; ; page++) {
    const result = await api('GET', `/api/groups/${group.id}/contacts?page=${page}&size=25`);
    for (const item of result.items) existing.add(item.displayName);
    if ((page + 1) * 25 >= result.total) break;
  }
  if (existing.size >= CONTACT_COUNT) {
    console.log(`Skupina »${GROUP_TITLE}« za ${EMAIL} že ima ${existing.size} kontaktov – nič ni spremenjeno.`);
    return;
  }
  if (existing.size > 0) console.log(`Skupina »${GROUP_TITLE}« že obstaja (${existing.size} kontaktov) – dopolnjujem.`);

  const seen = new Set();
  let total = existing.size;
  while (total < CONTACT_COUNT) {
    const contact = makeContact();
    const name = `${contact.firstName} ${contact.lastName}`;
    if (seen.has(name)) continue; // brez nenamernih dvojnikov
    seen.add(name);
    if ([...existing].some((n) => n.includes(contact.firstName) && n.includes(contact.lastName))) continue;
    await createContact(api, group.id, contact);
    total++;
    if (total % 50 === 0) console.log(`  ${total}/${CONTACT_COUNT} kontaktov`);
  }
  console.log(`Pripravljeno: ${EMAIL} ima skupino »${GROUP_TITLE}« s ${total} kontakti.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
