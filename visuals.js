// The button previews the next scene. IDs are persisted across visits.
const visuals = [
  { id: 'mountains', label: 'Горы', icon: 'M2 19 9 6l8 13H2m12-5 3-4 5 9h-5', draw: drawLandscape },
  { id: 'waves', label: 'Волны', icon: 'M2 7q5-4 10 0t10 0M2 12q5-4 10 0t10 0M2 17q5-4 10 0t10 0', draw: drawWaves },
  { id: 'rings', label: 'Кольца', icon: 'M12 3a9 9 0 1 0 .01 0M12 8a4 4 0 1 0 .01 0', draw: drawRings },
  { id: 'bars', label: 'Полосы', icon: 'M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 9v6', draw: drawBars },
  { id: 'stars', label: 'Звёзды', icon: 'M10 5Q10 13 2 13Q10 13 10 21Q10 13 18 13Q10 13 10 5M18 2v6m-3-3h6', draw: drawStars },
  { id: 'moon', label: 'Луна', icon: 'M5 13a7 7 0 1 1 14 0M2 14h20M6 18h12m-8 4h4', draw: drawMoon },
];

function drawRings(g, w, h, colors, phase, level) {
  g.translate(w / 2, h / 2);
  const radius = Math.min(w, h) * .39;
  for (let i = 0; i < 6; i++) {
    const t = phase * .65 + i * 1.1;
    g.strokeStyle = colors[i % 2];
    g.globalAlpha = .85 - .115 * i;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(radius * .05 * Math.cos(t), radius * .05 * Math.sin(t),
      radius * (.31 + i * .13 + .06 * Math.sin(t) + .09 * level), 0, 2 * Math.PI);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.fillStyle = '#f3edda';
  g.beginPath();
  g.arc(0, 0, 3 + 3 * level, 0, 2 * Math.PI);
  g.fill();
}

function drawBars(g, w, h, colors, phase, level) {
  const step = Math.min(w * .8 / 48, 12);
  g.lineCap = 'round';
  g.lineWidth = step * .42;
  for (let i = -24; i <= 24; i++) {
    const envelope = Math.cos(i / 50 * Math.PI);
    const pulse = Math.sin(i * .37 + phase) * Math.cos(i * .11 - phase * .55);
    const size = h * envelope * (.18 + pulse * .12 + level * .13);
    g.globalAlpha = .35 + .6 * envelope;
    g.strokeStyle = colors[i < 0 ? 0 : 1];
    g.beginPath();
    g.moveTo(w / 2 + i * step, h / 2 - size);
    g.lineTo(w / 2 + i * step, h / 2 + size);
    g.stroke();
  }
}

function drawStars(g, w, h, colors, phase, level) {
  for (let i = 1; i <= 84; i++) {
    const x = (i * .618034 + phase * .003 * (1 + i % 3)) % 1;
    const y = .1 + .8 * ((i * i * .414214) % 1);
    const light = .6 + .35 * Math.sin(phase * 1.4 + i);
    g.fillStyle = i % 4 ? colors[i % 2] : '#fff3d8';
    g.globalAlpha = light * Math.sin(Math.PI * x);
    g.beginPath();
    g.arc(x * w, y * h, .75 + (i % 7 === 0 ? 1.45 + level : .45 * light), 0, 2 * Math.PI);
    g.fill();
  }
}

function drawMoon(g, w, h, colors, phase, level) {
  g.translate(w / 2, h * .56);
  const radius = Math.min(w, h) * .175;
  g.fillStyle = '#f5e9cc';
  g.beginPath();
  g.arc(0, -radius * 1.25, radius, 0, 2 * Math.PI);
  g.fill();
  g.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const t = phase + i * 2.3;
    const x = radius * .23 * Math.sin(t);
    const half = i ? radius * (1 - i * .085) * (1 + .23 * Math.cos(t) + level * .25) : w * .33;
    g.globalAlpha = .8 - i * .065;
    g.strokeStyle = i % 2 ? colors[1] : colors[0];
    g.lineWidth = i ? 2 : 1;
    g.beginPath();
    g.moveTo(x - half, i * h * .034);
    g.lineTo(x + half, i * h * .034);
    g.stroke();
  }
}

function drawWaves(g, w, h, colors, phase, level) {
  const grad = g.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(.68, colors[1]);
  grad.addColorStop(1, colors[0]);
  g.strokeStyle = grad;
  g.globalCompositeOperation = 'lighter';
  // Bundles of fine contours converge at the crests and fan out in the troughs.
  for (let band = 0; band < 2; band++) {
    for (let i = 0; i <= 44; i++) {
      const t = i / 44, a = phase + band * 2.4;
      g.beginPath();
      for (let j = 0; j <= 120; j++) {
        const x = j / 120;
        const y = Math.sin(x * 7.6 + a + t * 1.45) * (.18 + level * .1)
          + Math.sin(x * 13 - a * .7 - t * 1.7) * .105
          + (t - .5) * .17 + band * .06;
        g.lineTo(x * w, (.48 + y) * h);
      }
      g.globalAlpha = (.12 + .48 * t ** 5) * (band ? .48 : 1);
      g.lineWidth = .75;
      g.stroke();
    }
  }
}
