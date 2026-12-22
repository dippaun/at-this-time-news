#!/usr/bin/env node
// Guard: Kalavad / Gujarat village stock queries stay India-anchored, and Western / Fahrenheit metadata is rejected.
import path from 'path';
import { createRequire } from 'module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(path.join(root, 'package.json'));
const jiti = require('jiti')(path.join(root, 'scripts', 'x.cjs'), { interopDefault: true });
const { visualQueriesFromEnglish } = jiti(path.join(root, 'lib', 'photo-translate.ts'));
const { indiaAnchorQuery, westernStockReject, indiaAiPrompt } = jiti(path.join(root, 'lib', 'india-photo.ts'));

const fail = (msg) => { console.error('FAIL', msg); process.exitCode = 1; };
const ok = (msg) => console.log('ok', msg);

const heat = visualQueriesFromEnglish('Temperature rises in Kalavad village Gujarat');
if (!heat.queries.length) fail('heat story produced no queries');
if (heat.queries.some((q) => /^(temperature|thermometer)$/i.test(q))) fail(`bare temperature query: ${JSON.stringify(heat.queries)}`);
if (heat.queries.some((q) => /\bthermometer\b/i.test(q))) fail(`thermometer leaked into queries: ${JSON.stringify(heat.queries)}`);
if (!heat.queries.every((q) => /\b(india|indian|gujarat|saurashtra)\b/i.test(q))) fail(`queries missing India/Gujarat: ${JSON.stringify(heat.queries)}`);
if (!heat.queries.some((q) => /indian weather heat sun|gujarat village summer/i.test(q))) fail(`heat story missing Indian weather expansion: ${JSON.stringify(heat.queries)}`);
else ok(`heat queries ${JSON.stringify(heat.queries)}`);

const cotton = visualQueriesFromEnglish('Cotton harvest by farmers');
if (!cotton.queries.every((q) => /\b(india|indian|gujarat|saurashtra)\b/i.test(q))) fail(`cotton queries missing India: ${JSON.stringify(cotton.queries)}`);
else ok(`cotton queries ${JSON.stringify(cotton.queries)}`);

const bare = indiaAnchorQuery('temperature');
if (/\b(temperature|thermometer|fahrenheit)\b/i.test(bare) || !/\b(india|indian|gujarat)\b/i.test(bare)) fail(`bare temperature anchor: ${bare}`);
else ok(`bare temperature rewritten to "${bare}"`);

if (!westernStockReject('Thermometer showing 102 F in New York USA')) fail('US Fahrenheit thermometer was not rejected');
else ok('US Fahrenheit thermometer rejected');
if (!westernStockReject('suburban street', 'United States')) fail('US location was not rejected');
else ok('US location rejected');
if (westernStockReject('Indian farmer in cotton field Gujarat')) fail('Indian farm photo was rejected');
else ok('Indian farm photo kept');

const prompt = indiaAiPrompt('farmers harvesting cotton');
if (!/rural Gujarat/i.test(prompt) || !/Fahrenheit/i.test(prompt) || !/Western/i.test(prompt)) fail(`AI prompt missing Gujarat / Western bans: ${prompt.slice(0, 180)}`);
else ok('AI prompt anchored to rural Gujarat');

if (!process.exitCode) console.log('verify-india-photos: all checks passed');
