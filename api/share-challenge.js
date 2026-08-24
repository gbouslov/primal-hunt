import { intParam, sendShareHtml, styleLabel, worldLabel } from './share-utils.js';

export default function handler(req, res) {
  const params = new URL(req.url || '/api/share-challenge', 'https://primal-hunt.local').searchParams;
  const meat = intParam(params, 'meat', 0);
  const mammoths = intParam(params, 'mammoths', 0);
  const bison = intParam(params, 'bison', 0);
  const reindeer = intParam(params, 'reindeer', 0);
  const best = intParam(params, 'best', 0);
  const style = styleLabel(params.get('style') || '');
  const world = worldLabel(params.get('world') || '');
  sendShareHtml(req, res, {
    title: `Beat ${meat} Meat - Primal Hunt Daily`,
    description: `${world}, one hunt. Target ${meat} meat, ${mammoths} mammoths, ${bison} bison, ${reindeer} reindeer, ${best}m best throw, ${style}.`,
    imageAlt: 'Primal Hunt cave-painting mammoth hunt social preview',
    redirectPath: '/share/challenge.html',
  });
}
