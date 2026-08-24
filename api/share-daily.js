import { intParam, sendShareHtml, styleLabel, worldLabel } from './share-utils.js';

export default function handler(req, res) {
  const params = new URL(req.url || '/api/share-daily', 'https://primal-hunt.local').searchParams;
  const meat = intParam(params, 'meat', 0);
  const mammoths = intParam(params, 'mammoths', 0);
  const bison = intParam(params, 'bison', 0);
  const reindeer = intParam(params, 'reindeer', 0);
  const deaths = intParam(params, 'deaths', 0);
  const best = intParam(params, 'best', 0);
  const style = styleLabel(params.get('style') || '');
  const world = worldLabel(params.get('world') || '');
  sendShareHtml(req, res, {
    title: `${meat} Meat - Primal Hunt Daily Saga`,
    description: `${world}. ${mammoths} mammoths, ${bison} bison, ${reindeer} reindeer, ${deaths} deaths, ${best}m best throw. ${style}.`,
    imageAlt: 'Primal Hunt cave-painting mammoth hunt social preview',
    redirectPath: '/share/daily-card.html',
  });
}
