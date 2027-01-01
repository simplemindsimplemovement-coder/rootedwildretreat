import { deps } from '../../lib/setup.mjs';
import { sweep } from '../../lib/signup.mjs';
export default async (req, context) => { const d = deps(context); if (d) console.log('Daily check', JSON.stringify(await sweep(d))); };
export const config = { schedule: '0 16 * * *' }; // 9 a.m. Mountain in winter, 10 a.m. in summer: after class
