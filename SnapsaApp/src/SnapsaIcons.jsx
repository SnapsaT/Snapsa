import React, { useId } from 'react';
import './SnapsaIcons.css';
import ART from './SnapsaIconArt';

/**
 * SNAPSA icon library.
 *   <Emo e="🎁" size={24} />      emoji in, our icon out
 *   <Emo name="rocket" size={32} />
 *   animated={false}  turns motion off      label="Like"  adds an accessible name
 * Icons with painted neon art (SnapsaIconArt.js) use that art; the rest are drawn as SVG below.
 */

const SVG_NAMES = [
  'clap', 'heart', 'star', 'rose', 'fire', 'rocket', 'crown', 'unicorn',
  'diamond', 'dragon', 'galaxy', 'african_drum', 'elephant', 'lion',
  'samba', 'lantern', 'sakura', 'eiffel', 'pyramid', 'maple', 'kangaroo',
  'gift', 'sparkles', 'globe', 'question', 'bolt', 'timer', 'megaphone',
  'vibrate', 'bell', 'pinkheart', 'chat', 'user', 'coin', 'scroll',
  'sprout', 'glowstar', 'dizzy', 'camera', 'music'
];

const MAP = {
  '👏': 'clap', '❤': 'heart', '⭐': 'star', '🌹': 'rose', '🔥': 'fire', '🚀': 'rocket', '👑': 'crown', '🦄': 'unicorn',
  '💎': 'diamond', '🐉': 'dragon', '🌌': 'galaxy', '🪘': 'african_drum', '🐘': 'elephant', '🦁': 'lion', '🥁': 'samba',
  '🏮': 'lantern', '🌸': 'sakura', '🗼': 'eiffel', '🏛': 'pyramid', '🔺': 'pyramid', '🍁': 'maple', '🦘': 'kangaroo', '🎁': 'gift',
  '✨': 'sparkles', '🌍': 'globe', '🌎': 'globe', '🌏': 'globe', '❓': 'question', '⚡': 'bolt', '⏱': 'timer', '📢': 'megaphone', '📣': 'megaphone', '📳': 'vibrate',
  '🔔': 'bell', '💗': 'pinkheart', '💬': 'chat', '👤': 'user', '🪙': 'coin', '📜': 'scroll', '🌱': 'sprout', '🌟': 'glowstar', '💫': 'dizzy', '😵‍💫': 'dizzy',
  '📷': 'camera', '🎵': 'music',
};

const clean = (value) => String(value || '').replace(/\uFE0F/g, '').trim();
const ANIMATED = new Set([
  'heart', 'pinkheart', 'star', 'glowstar', 'rose', 'fire', 'rocket',
  'galaxy', 'sparkles', 'bell', 'bolt', 'dizzy', 'sprout'
]);

// painted neon art: icon name -> key in SnapsaIconArt.js
const ART_ALIAS = { sakura:'sakura', lantern:'lantern', gift:'gift', coin:'coin', bell:'bell', bolt:'bolt', scroll:'scroll', chat:'chat', user:'profile', camera:'camera', lock:'lock', wallet:'wallet', sliders:'sliders', home:'home', compass:'compass', music:'music', music_blue:'music_blue', chat_blue:'chat_blue', chat_blue2:'chat_blue2', user_blue:'user_blue', profile:'profile' };

export const hasIcon = (value) => {
  const key = clean(value);
  return Boolean(MAP[key] || SVG_NAMES.includes(key) || ART_ALIAS[key]);
};

/** Painted neon icon as an image. Used by the bottom bar. active={false} dims it. */
export function ArtIcon({ name, size = 24, style, className, active = true }) {
  const src = ART[ART_ALIAS[name] || name];
  if (!src) return null;
  return <img src={src} alt="" draggable={false} width={size} height={size} className={className}
    style={{ display: 'inline-block', width: size, height: size, objectFit: 'contain', flexShrink: 0, verticalAlign: '-0.2em', opacity: active ? 1 : 0.72, ...style }} />;
}

function Art({ name, uid }) {
  const common = { stroke: `url(#${uid}-metal)`, strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' };
  const path = (d, props = {}) => <path d={d} {...common} {...props} />;
  const ellipse = (cx, cy, rx, ry, props = {}) => <ellipse cx={cx} cy={cy} rx={rx} ry={ry} {...common} {...props} />;
  const circle = (cx, cy, r, props = {}) => <circle cx={cx} cy={cy} r={r} {...common} {...props} />;
  const line = (x1, y1, x2, y2, props = {}) => <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} {...props} />;
  const fill = (color) => ({ fill: color });
  switch (name) {
    case 'heart': return <>{path('M50 86 15 52C-2 31 22 8 42 25L50 33 58 25C78 8 102 31 85 52Z', fill(`url(#${uid}-red)`))}{path('M18 39Q25 17 42 31', { stroke: '#fff', opacity: .8, strokeWidth: 3, fill: 'none' })}</>;
    case 'pinkheart': return <>{path('M50 86 15 52C-2 31 22 8 42 25L50 33 58 25C78 8 102 31 85 52Z', fill(`url(#${uid}-pink)`))}{path('M18 39Q25 17 42 31', { stroke: '#fff', opacity: .8, strokeWidth: 3, fill: 'none' })}</>;
    case 'clap': return <>{path('M17 49 28 25Q31 19 36 23L43 37 51 14Q54 7 60 10Q65 12 63 18L58 39 67 22Q71 16 76 20Q80 23 77 29L69 47 78 37Q84 33 88 38Q91 42 87 48L70 76Q59 91 40 82L23 71Z', fill(`url(#${uid}-gold)`))}{path('M12 55l-7 12m15-3-5 13m-3-31-8 2', { stroke: '#ffcf8b' })}</>;
    case 'star': case 'glowstar': return <>{path('M50 7 61 37 93 39 68 59 76 91 50 73 24 91 32 59 7 39 39 37Z', fill(`url(#${uid}-gold)`))}{path('M50 17 56 43 82 43 61 58 69 82 50 67 31 82 39 58 18 43 44 43Z', { fill: 'none', stroke: '#fff2bd', opacity: .65 })}</>;
    case 'rose': return <>{path('M50 43C18 30 30 4 49 19 57 0 81 13 67 30 91 24 91 52 66 54 57 68 34 59 38 45Z', fill('#e72f69'))}{path('M49 43q-12-16 5-20 13 7-5 20 21-9 17 7-9 9-17-7Z', { fill: '#8d153f' })}{path('M51 57Q49 77 62 91M51 72l-20-8 6 17 14-2 12 12 13-18-18 2', { fill: '#37a86a', stroke: '#65d78d' })}</>;
    case 'fire': return <>{path('M52 8Q62 31 49 42 56 26 39 18 42 39 27 53 8 78 34 91 62 105 78 82 95 56 70 32 73 54 60 60 66 34 52 8Z', fill(`url(#${uid}-fire)`))}{path('M49 51Q58 67 48 76 39 85 43 91 24 83 36 65Z', { fill: '#fff2a3', stroke: '#ffb33d' })}</>;
    case 'rocket': return <>{path('M50 7Q79 25 69 60L50 84 31 60Q21 25 50 7Z', fill(`url(#${uid}-blue)`))}{circle(50, 42, 9, { fill: '#101b3c', stroke: '#a9eaff', strokeWidth: 3 })}{path('M31 55 14 69 30 72M69 55 86 69 70 72M42 79 50 98 58 79', { fill: `url(#${uid}-fire)`, stroke: '#ff9d44' })}</>;
    case 'crown': return <>{path('M12 34 31 51 49 18 68 51 88 34 82 78 18 78Z', fill(`url(#${uid}-gold)`))}{path('M18 84H82', { stroke: '#fff0b0', strokeWidth: 5 })}{[12,31,49,68,88].map((x,i)=><circle key={i} cx={x} cy={i===2?17:34} r="4" fill="#fff0b0"/>)}</>;
    case 'unicorn': return <>{path('M26 78Q12 51 31 31L53 24 67 40Q83 52 72 74L59 88 35 88Z', fill(`url(#${uid}-lilac)`))}{path('M43 29 51 5 61 34', { fill: `url(#${uid}-gold)` })}{path('M28 42 15 27 19 55M58 48q9 8 0 14', { fill: 'none', stroke: '#fff' })}{circle(58,48,2,{fill:'#202044',stroke:'none'})}</>;
    case 'diamond': return <>{path('M25 14H75L94 38 50 91 6 38Z', fill(`url(#${uid}-blue)`))}{path('M25 14 37 38 50 14 63 38 75 14M6 38H94M37 38 50 91 63 38', { fill: 'none', stroke: '#d9f5ff', opacity: .8 })}</>;
    case 'dragon': return <>{path('M17 73Q4 50 29 39L22 22 43 31Q58 7 77 22L70 40 92 48 75 57 83 76 61 68 48 91 39 70Z', fill(`url(#${uid}-fire)`))}{path('M30 38 12 15 44 29M57 28 78 9 73 39M74 48l12 2', { fill: 'none', stroke: '#ffd28b' })}{circle(63,43,3,{fill:'#fff2a0',stroke:'none'})}</>;
    case 'galaxy': return <>{ellipse(50,50,43,22,{transform:'rotate(-25 50 50)',fill:'none',stroke:'#6c62ff',strokeWidth:10,opacity:.8})}{ellipse(50,50,31,13,{transform:'rotate(-25 50 50)',fill:'none',stroke:'#ff7ad9',strokeWidth:5})}{circle(50,50,9,{fill:'#fff1bd',stroke:'#a9c9ff'})}{circle(22,31,3,{fill:'#fff'})}{circle(77,68,2,{fill:'#fff'})}</>;
    case 'african_drum': return <>{path('M28 25Q50 8 72 25L68 76Q50 91 32 76Z', fill(`url(#${uid}-wood)`))}{ellipse(50,25,22,8,{fill:'#ffd49a',stroke:'#fff0ce'})}{path('M30 42l40 0M31 56l38 0M33 71l34 0M37 29l-4 46m30-46 4 46', { stroke: '#f8c18a', opacity: .7 })}</>;
    case 'elephant': return <>{path('M27 38Q28 16 53 20 79 21 78 48L83 69Q84 91 68 88L66 66 51 68 48 88 34 88 34 63Q12 62 15 44 17 30 27 38Z', fill(`url(#${uid}-blue)`))}{path('M76 44Q94 48 86 73 82 84 74 75', { fill: 'none', stroke: '#a9dfff', strokeWidth: 9 })}{circle(62,39,2,{fill:'#fff',stroke:'none'})}</>;
    case 'lion': return <>{circle(50,49,39,{fill:`url(#${uid}-gold)`,stroke:'#ffb34f',strokeWidth:4})}{path('M31 43Q50 23 69 43L65 72Q50 88 35 72Z', { fill: '#e9a45c', stroke: '#fff0c8' })}{path('M38 54l7 3m10 0 7-3M45 67q5 5 10 0', { stroke: '#713b28', fill:'none' })}{circle(42,51,2,{fill:'#382018',stroke:'none'})}{circle(58,51,2,{fill:'#382018',stroke:'none'})}</>;
    case 'samba': return <>{path('M17 53 29 20 43 42 56 12 67 41 83 23 77 72 50 89 24 72Z', fill(`url(#${uid}-jewel)`))}{path('M22 52Q50 38 78 52L72 72Q50 86 28 72Z', { fill: '#19234d', stroke:'#f9ce70' })}{ellipse(39,59,7,9,{fill:'#ffcf58',stroke:'#fff0ae'})}{ellipse(61,59,7,9,{fill:'#ffcf58',stroke:'#fff0ae'})}</>;
    case 'lantern': return <>{path('M35 23H65L72 39 68 78 50 91 32 78 28 39Z', fill(`url(#${uid}-gold)`))}{path('M38 28 50 12 62 28M50 8v-5M34 40h32M34 76h32', { fill:'none',stroke:'#ffe9aa' })}{path('M50 42q-14 15 0 26 14-11 0-26Z',{fill:'#ff9b39',stroke:'#fff0a8'})}</>;
    case 'sakura': return <>{[ [50,24],[73,43],[64,69],[36,69],[27,43] ].map(([x,y],i)=><path key={i} d={`M50 50 Q${x-13} ${y-10} ${x} ${y-18} Q${x+14} ${y-10} 50 50Z`} transform={`rotate(${i*72} 50 50)`} fill={`url(#${uid}-pink)`} stroke="#ffd9f1" strokeWidth="2"/>)}{circle(50,50,7,{fill:'#ffdc74',stroke:'#fff4bd'})}</>;
    case 'eiffel': return <>{path('M50 8 39 48 18 91H82L61 48Z', { fill:`url(#${uid}-gold)` })}{path('M39 48H61M31 66H69M24 82H76M50 8 45 48 50 91 55 48Z', { fill:'none',stroke:'#fff0bd' })}</>;
    case 'pyramid': return <>{path('M50 10 7 88H93Z',fill(`url(#${uid}-gold)`))}{path('M50 10 50 88 93 88Z',{fill:'#b66b2f',stroke:'#ffdf9c'})}{path('M28 50H72M18 69H82', { fill:'none',stroke:'#ffe0a0' })}</>;
    case 'maple': return <>{path('M50 7 59 28 76 17 73 39 93 42 75 58 82 78 57 72 50 94 42 72 18 78 25 58 7 42 27 39 24 17 41 28Z',fill('#ed3e4d'))}{path('M50 69v25', { stroke:'#ffcf8d',strokeWidth:5 })}</>;
    case 'kangaroo': return <>{path('M36 85Q18 78 25 58L36 47 31 19 42 8 49 44Q63 39 70 54L88 71 80 81 60 67 55 89Z',fill(`url(#${uid}-wood)`))}{path('M42 18 34 3 46 12M58 54q10 8 14 18', { fill:'none',stroke:'#ffe0ae' })}{circle(46,28,2,{fill:'#20172b',stroke:'none'})}</>;
    case 'gift': return <>{path('M15 37H85V87H15Z',fill(`url(#${uid}-blue)`))}{path('M10 27H90V42H10Z',fill(`url(#${uid}-pink)`))}{path('M43 27Q18 23 26 10 40 2 50 27 60 2 74 10 82 23 57 27Z',fill(`url(#${uid}-gold)`))}{path('M45 28V87M55 28V87',{stroke:'#fff1c1',strokeWidth:4})}</>;
    case 'sparkles': return <>{path('M50 7 58 38 89 47 58 56 50 88 42 56 11 47 42 38Z',fill(`url(#${uid}-blue)`))}{path('M82 9 86 22 99 26 86 30 82 43 78 30 65 26 78 22Z',fill(`url(#${uid}-pink)`))}{circle(18,76,4,{fill:'#ffe69a',stroke:'none'})}</>;
    case 'globe': return <>{circle(50,50,41,{fill:`url(#${uid}-blue)`})}{path('M20 31 34 24 42 32 37 43 25 45 22 59 35 68 45 61 54 67 50 82M57 16 62 29 76 33 82 47 72 55 68 70 56 78', { fill:'#42c783',stroke:'#9dffc5',strokeWidth:5 })}{ellipse(50,50,18,41,{fill:'none',stroke:'#c8f0ff',opacity:.7})}{path('M11 50H89M18 31H82M18 69H82',{fill:'none',stroke:'#c8f0ff',opacity:.5})}</>;
    case 'question': return <>{path('M29 34Q28 12 51 12 77 12 76 36 75 51 55 58L52 68',{fill:'none',stroke:`url(#${uid}-blue)`,strokeWidth:13})}{circle(51,86,6,{fill:`url(#${uid}-blue)`})}</>;
    case 'bolt': return <>{path('M57 6 19 56H45L37 94 82 39H55Z',fill(`url(#${uid}-gold)`))}{path('M57 6 19 56H45L37 94',{fill:'none',stroke:'#fff1b4',strokeWidth:2})}</>;
    case 'timer': return <>{circle(50,55,36,{fill:`url(#${uid}-lilac)`})}{path('M42 12H58M50 12V19M76 27l8-8',{fill:'none',stroke:'#e9e3ff',strokeWidth:5})}{path('M50 55 50 32M50 55 68 65',{stroke:'#ffcf74',strokeWidth:4})}{circle(50,55,4,{fill:'#fff'})}</>;
    case 'megaphone': return <>{path('M14 42 78 18V78L14 58Z',fill(`url(#${uid}-pink)`))}{path('M14 42 5 42V59H14M31 63 39 88 53 88 47 69',{fill:`url(#${uid}-blue)`})}{path('M83 33q13 13 0 27M89 23q21 25 0 47',{fill:'none',stroke:'#8deaff',strokeWidth:3})}</>;
    case 'vibrate': return <>{path('M31 13H69L76 86H24Z',fill(`url(#${uid}-blue)`))}{path('M37 22H63V69H37Z',{fill:'#172451',stroke:'#8edfff'})}{path('M14 30Q4 50 14 70M86 30Q96 50 86 70M7 20Q-5 50 7 80M93 20Q105 50 93 80',{fill:'none',stroke:'#8bdcff',strokeWidth:3})}{circle(50,77,3,{fill:'#fff'})}</>;
    case 'bell': return <>{path('M24 69Q32 56 31 39 31 15 50 15 69 15 69 39 68 56 76 69L83 76H17Z',fill(`url(#${uid}-gold)`))}{path('M41 83Q50 96 59 83',{fill:'none',stroke:'#ffe9a2',strokeWidth:5})}{circle(50,12,4,{fill:'#fff0b3'})}</>;
    case 'chat': return <>{path('M13 19Q13 12 22 12H78Q87 12 87 21V62Q87 71 78 71H43L24 88V71H22Q13 71 13 62Z',fill(`url(#${uid}-blue)`))}{[35,50,65].map(x=><circle key={x} cx={x} cy="42" r="4" fill="#eafaff"/>)}</>;
    case 'user': return <>{circle(50,31,17,{fill:`url(#${uid}-blue)`})}{path('M16 88Q17 57 50 57 83 57 84 88Z',fill(`url(#${uid}-blue)`))}{path('M31 75Q50 86 69 75',{fill:'none',stroke:'#d6f6ff',opacity:.7})}</>;
    case 'coin': return <>{circle(50,50,41,{fill:`url(#${uid}-gold)`,stroke:'#fff0a9',strokeWidth:4})}{circle(50,50,32,{fill:'none',stroke:'#b66a19',strokeWidth:2})}{path('M62 31Q39 20 34 39 29 51 53 53 75 57 63 73 52 88 31 73M50 20V80',{fill:'none',stroke:'#fff1bb',strokeWidth:5})}</>;
    case 'scroll': return <>{path('M24 14H77Q87 14 83 25H31V76Q15 88 15 72V24Q15 14 24 14Z',fill(`url(#${uid}-gold)`))}{path('M32 36H72M32 49H68M32 62H72',{stroke:'#fff0c6',strokeWidth:3})}</>;
    case 'sprout': return <>{path('M50 88V46M50 57Q18 56 18 27 46 25 50 49M50 48Q51 17 82 17 84 47 50 57',{fill:`url(#${uid}-green)`,stroke:'#baffbd',strokeWidth:3})}{path('M35 88H65',{stroke:'#b77b45',strokeWidth:5})}</>;
    case 'dizzy': return <>{circle(50,50,39,{fill:`url(#${uid}-lilac)`})}{path('M28 39q8-11 16 0m12 0q8-11 16 0M30 62l9-7 9 7 9-7 9 7',{fill:'none',stroke:'#fff',strokeWidth:4})}{path('M50 5v-8M88 20l7-6M12 20 5 14',{stroke:'#ffe88c',strokeWidth:3})}</>;
    case 'camera': return <>{path('M12 31H31L39 20H61L69 31H88V82H12Z',fill(`url(#${uid}-lilac)`))}{circle(50,55,18,{fill:'#101c45',stroke:'#b5e8ff',strokeWidth:5})}{circle(50,55,9,{fill:`url(#${uid}-blue)`})}{circle(77,41,4,{fill:'#fff'})}</>;
    case 'music': return <>{path('M58 16V70Q58 84 43 84 30 84 31 73 32 62 49 63V25L83 16V61Q83 76 68 76 55 76 56 65 57 54 74 54V22Z',fill(`url(#${uid}-blue)`))}{path('M58 25 83 18',{stroke:'#fff',strokeWidth:3})}</>;
    default: return null;
  }
}

export function Emo({ e, name, size = 20, style, className = '', animated, label }) {
  const reactId = useId();
  const uid = `sx${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const key = name || MAP[clean(e)] || clean(e);

  const artKey = ART_ALIAS[key];
  if (artKey && ART[artKey]) {
    return <ArtIcon name={artKey} size={size * 1.15} className={className} style={{ verticalAlign: '-0.25em', ...style }} />;
  }

  if (!SVG_NAMES.includes(key)) {
    return (e || name) ? (
      <span className={className} role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true}
        style={{ display: 'inline-block', fontSize: size * 0.9, lineHeight: 1, verticalAlign: '-0.15em', ...style }}>{e || name}</span>
    ) : null;
  }

  const motion = animated === undefined ? ANIMATED.has(key) : animated;
  const titleId = `${uid}-title`;
  const g = (n) => `${uid}-${n}`;
  return (
    <svg
      className={`snapsa-emo snapsa-emo--${key} ${motion ? 'snapsa-emo--animated' : ''} ${className}`}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={{ flex: '0 0 auto', overflow: 'visible', ...style }}
      role={label ? 'img' : undefined}
      aria-labelledby={label ? titleId : undefined}
      aria-hidden={label ? undefined : true}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={g("metal")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff7dc"/><stop offset=".42" stopColor="#d6eaff"/><stop offset="1" stopColor="#8b72dc"/>
        </linearGradient>
        <linearGradient id={g("red")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ff9b9b"/><stop offset=".45" stopColor="#f21c45"/><stop offset="1" stopColor="#7e092b"/></linearGradient>
        <linearGradient id={g("pink")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffd5f5"/><stop offset=".5" stopColor="#f04bb8"/><stop offset="1" stopColor="#8b168d"/></linearGradient>
        <linearGradient id={g("blue")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#b9f5ff"/><stop offset=".45" stopColor="#398cff"/><stop offset="1" stopColor="#3021a5"/></linearGradient>
        <linearGradient id={g("gold")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff4bd"/><stop offset=".4" stopColor="#ffbf43"/><stop offset="1" stopColor="#a84d0b"/></linearGradient>
        <linearGradient id={g("fire")} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff5a2"/><stop offset=".4" stopColor="#ff9a26"/><stop offset="1" stopColor="#e32624"/></linearGradient>
        <linearGradient id={g("lilac")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f0dcff"/><stop offset=".5" stopColor="#9c79ff"/><stop offset="1" stopColor="#3a2d9c"/></linearGradient>
        <linearGradient id={g("wood")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffe0a5"/><stop offset=".5" stopColor="#b76b36"/><stop offset="1" stopColor="#64321f"/></linearGradient>
        <linearGradient id={g("jewel")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#7dffe0"/><stop offset=".5" stopColor="#5d64ef"/><stop offset="1" stopColor="#e34bb5"/></linearGradient>
        <linearGradient id={g("green")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#d9ff9a"/><stop offset=".5" stopColor="#4bc878"/><stop offset="1" stopColor="#08794f"/></linearGradient>
        <filter id={`${uid}-shadow`} x="-35%" y="-35%" width="170%" height="180%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="blur"/>
          <feOffset dy="3" result="offset"/>
          <feComponentTransfer><feFuncA type="linear" slope=".35"/></feComponentTransfer>
          <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
        </filter>
      </defs>
      {label && <title id={titleId}>{label}</title>}
      <g filter={`url(#${uid}-shadow)`}><Art name={key} uid={uid}/></g>
      <path className="snapsa-emo__shine" d="M22 24Q35 7 56 13" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" opacity=".6"/>
    </svg>
  );
}

export const ICON_NAMES = [...new Set([...SVG_NAMES, ...Object.keys(ART_ALIAS)])];
export default Emo;
