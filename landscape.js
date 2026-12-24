/* The sky and terrain are rendered once per size, pixel ratio and track tint. */
var drawLandscape = (() => {
  const scenes = new WeakMap();
  const ink = [23, 29, 28];

  function randomFrom(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function mix(a, b, weight) {
    return a.map((value, i) => Math.round(value + (b[i] - value) * weight));
  }

  function rgba(color, alpha = 1) {
    return 'rgba(' + color.join(',') + ',' + alpha + ')';
  }

  function tintFrom(hex) {
    const match = /^#([a-f\d]{3}|[a-f\d]{6})$/i.exec(hex || '');
    if (!match) return [94, 151, 132];
    const digits = match[1].length === 3 ? match[1].replace(/./g, '$&$&') : match[1];
    return digits.match(/../g).map(pair => parseInt(pair, 16));
  }

  function glow(g, x, y, rx, ry, color, alpha) {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const light = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, rgba(color, alpha));
    light.addColorStop(.44, rgba(color, alpha * .55));
    light.addColorStop(1, rgba(color, 0));
    g.fillStyle = light;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  function sky(g, w, h, tint) {
    const color = (base, amount) => rgba(mix(base, tint, amount));
    const gradient = g.createLinearGradient(0, 0, w * .13, h * .86);
    gradient.addColorStop(0, color([16, 27, 28], .055));
    gradient.addColorStop(.37, color([30, 51, 51], .095));
    gradient.addColorStop(.67, color([74, 107, 99], .15));
    gradient.addColorStop(1, color([134, 156, 134], .19));
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);

    const random = randomFrom(3618);
    const mx = w * .746, my = h * .237, radius = h * .049;
    glow(g, mx, my + h * .12, w * .38, h * .48, [177, 199, 156], .16);
    glow(g, mx, my, radius * 5.7, radius * 5.7, [229, 218, 164], .17);
    glow(g, mx, my, radius * 2.5, radius * 2.5, [252, 234, 185], .19);

    for (let i = 0; i < 175; i++) {
      const x = random() * w, y = random() * h * .61;
      const strength = random() ** 2 * (1 - y / (h * .68));
      const distance = Math.hypot(x - mx, y - my);
      if (distance < radius * 1.5) continue;
      const size = .22 + strength * .68;
      g.fillStyle = rgba([221, 229, 195], strength * .72);
      g.beginPath();
      g.arc(x, y, size, 0, Math.PI * 2);
      g.fill();
    }

    const moon = g.createLinearGradient(mx - radius, my - radius, mx + radius, my + radius);
    moon.addColorStop(0, '#fff4cd');
    moon.addColorStop(.62, '#eadcb4');
    moon.addColorStop(1, '#bdba99');
    g.save();
    g.beginPath();
    g.arc(mx, my, radius, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = moon;
    g.fillRect(mx - radius, my - radius, radius * 2, radius * 2);
    glow(g, mx - radius * .24, my - radius * .38, radius * .98, radius * .76, [255, 249, 213], .65);
    glow(g, mx + radius * .34, my + radius * .19, radius * .57, radius * .43, [134, 132, 106], .23);
    glow(g, mx - radius * .32, my + radius * .4, radius * .3, radius * .22, [156, 145, 112], .27);
    g.restore();
  }

  const mountains = [
    { seed: 219, rough: .019, top: [107, 135, 122], foot: [136, 155, 133], detail: .17,
      shape: [0,.61, .058,.554, .102,.577, .146,.485, .18,.518, .207,.496, .263,.568, .306,.556, .348,.607, .409,.565, .462,.583, .522,.509, .564,.546, .602,.478, .634,.518, .657,.508, .694,.559, .729,.541, .783,.599, .835,.531, .871,.552, .919,.476, .955,.534, 1,.542] },
    { seed: 19, rough: .028, top: [74, 111, 105], foot: [117, 147, 127], detail: .22,
      shape: [0,.568, .044,.51, .072,.521, .124,.398, .144,.444, .166,.431, .208,.475, .223,.467, .283,.54, .318,.531, .377,.621, .412,.613, .454,.646, .51,.628, .561,.69, .608,.668, .667,.687, .72,.646, .782,.665, .833,.602, .873,.604, .919,.571, .959,.598, 1,.575] },
    { seed: 552, rough: .027, top: [59, 95, 90], foot: [107, 134, 114], detail: .25,
      shape: [0,.732, .061,.713, .1,.736, .151,.668, .198,.692, .248,.642, .278,.67, .334,.644, .389,.699, .434,.695, .485,.732, .54,.718, .591,.676, .626,.685, .675,.627, .699,.636, .737,.58, .757,.594, .819,.496, .847,.521, .872,.477, .894,.509, .912,.505, .957,.544, 1,.527] },
    { seed: 956, rough: .029, top: [41, 71, 68], foot: [72, 98, 83], detail: .29,
      shape: [0,.608, .034,.574, .066,.587, .095,.55, .128,.595, .153,.604, .198,.671, .234,.666, .282,.712, .321,.698, .376,.746, .427,.742, .484,.783, .549,.799, .613,.801, .654,.841, .733,.832, .815,.872, .885,.847, .937,.853, 1,.82] },
    { seed: 87, rough: .023, top: [30, 51, 48], foot: [44, 65, 56], detail: .27,
      shape: [0,.886, .057,.869, .117,.882, .188,.898, .267,.881, .329,.908, .401,.881, .469,.894, .533,.868, .586,.869, .651,.829, .687,.844, .728,.814, .757,.819, .807,.763, .852,.768, .896,.718, .92,.727, .956,.677, .98,.693, 1,.672] }
  ];

  function ridge(shape, roughness, random, w, h) {
    const points = [{ x: 0, y: shape[1] * h }];
    function divide(x1, y1, x2, y2, rough) {
      if (x2 - x1 < .0045) {
        points.push({ x: x2 * w, y: y2 * h });
        return;
      }
      const split = .35 + random() * .3;
      const x = x1 + (x2 - x1) * split;
      const y = y1 + (y2 - y1) * split + (random() - .5) * rough;
      divide(x1, y1, x, y, rough * .57);
      divide(x, y, x2, y2, rough * .57);
    }
    for (let i = 2; i < shape.length; i += 2) {
      divide(shape[i - 2], shape[i - 1], shape[i], shape[i + 1], roughness);
    }
    return points;
  }

  function mountain(g, w, h, tint, layer) {
    const random = randomFrom(layer.seed);
    const points = ridge(layer.shape, layer.rough, random, w, h);
    const crest = mix(layer.top, tint, .12);
    const foot = mix(layer.foot, tint, .07);
    const top = Math.min(...points.map(point => point.y));
    g.save();
    g.beginPath();
    g.moveTo(points[0].x, points[0].y);
    for (const point of points) g.lineTo(point.x, point.y);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.closePath();
    g.clip();

    const fill = g.createLinearGradient(0, top, 0, h * .985);
    fill.addColorStop(0, rgba(crest));
    fill.addColorStop(.5, rgba(mix(crest, foot, .36)));
    fill.addColorStop(1, rgba(foot));
    g.fillStyle = fill;
    g.fillRect(0, top, w, h - top);

    for (let i = 0; i < points.length - 9;) {
      const { x, y } = points[i];
      const fall = h * (.072 + random() * .32);
      const lean = fall * (.19 + random() * .9) * (x < w * .45 ? 1 : -1);
      const width = h * (.018 + random() * .15);
      const highlighted = random() > .46;
      const stone = highlighted ? mix(crest, [175, 188, 157], .69) : mix(crest, ink, .72);
      const wash = g.createLinearGradient(0, y, 0, y + fall);
      const alpha = layer.detail * (.2 + random() * .74);
      wash.addColorStop(0, rgba(stone, alpha * .55));
      wash.addColorStop(.19, rgba(stone, alpha));
      wash.addColorStop(1, rgba(stone, 0));
      g.fillStyle = wash;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + lean * .36, y + fall * .38);
      g.lineTo(x + lean * .64, y + fall * .68);
      g.lineTo(x + lean, y + fall);
      g.lineTo(x + lean + width * .42, y + fall * .66);
      g.lineTo(x + lean * .46 + width, y + fall * .39);
      const shoulder = points[i + 5];
      g.lineTo(shoulder.x, shoulder.y);
      g.closePath();
      g.fill();
      i += 3 + Math.floor(random() * 7);
    }

    for (let i = 0; i < points.length; i += 2) {
      const { x, y } = points[i];
      const offset = (.004 + random() * .17) * h;
      const length = (.006 + random() * .043) * h;
      const drift = (x < w * .45 ? 1 : -1) * length * (.35 + random() * .64);
      g.strokeStyle = random() > .48
        ? rgba([191, 200, 171], layer.detail * .46 * random())
        : rgba(ink, layer.detail * .9 * random());
      g.lineWidth = .35 + random() * .47;
      g.beginPath();
      g.moveTo(x + offset * .27, y + offset);
      g.lineTo(x + drift * .62 + offset * .27, y + offset + length * .44);
      g.lineTo(x + drift + offset * .27, y + offset + length);
      g.stroke();
    }
    g.restore();
    return points;
  }

  function trees(g, w, h, points, seed, shade) {
    const random = randomFrom(seed);
    g.fillStyle = rgba(shade, .83);
    for (let i = 1; i < points.length; i += 1 + Math.floor(random() * 3)) {
      const { x, y } = points[i];
      if (random() < (x > w * .32 && x < w * .68 ? .68 : .31)) continue;
      const height = h * (.009 + .039 * random() ** 2);
      const breadth = height * (.18 + random() * .15);
      const lean = (random() - .5) * height * .17;
      g.beginPath();
      g.moveTo(x + lean, y - height);
      for (let branch = 1; branch <= 4; branch++) {
        g.lineTo(x - breadth * branch * .24, y - height * (.77 - branch * .18));
        g.lineTo(x - breadth * branch * .1, y - height * (.81 - branch * .18));
      }
      g.lineTo(x, y + height * .22);
      for (let branch = 4; branch >= 1; branch--) {
        g.lineTo(x + breadth * branch * .1, y - height * (.83 - branch * .18));
        g.lineTo(x + breadth * branch * .26, y - height * (.8 - branch * .18));
      }
      g.closePath();
      g.fill();
    }
  }

  function grain(g, w, h, seed) {
    const random = randomFrom(seed);
    for (let i = 0; i < w * h * .23; i++) {
      const x = random() * w, y = random() * h;
      const light = random() > .5;
      const alpha = random() * (light ? .09 : .135);
      g.fillStyle = light ? rgba([227, 228, 191], alpha) : rgba([7, 16, 18], alpha);
      const size = .3 + random() * .75;
      g.fillRect(x, y, size, size);
    }
  }

  function background(g, w, h, tint) {
    sky(g, w, h, tint);
    mountain(g, w, h, tint, mountains[0]);
    glow(g, w * .62, h * .586, w * .48, h * .105, [185, 202, 170], .43);
    mountain(g, w, h, tint, mountains[1]);
    glow(g, w * .52, h * .67, w * .63, h * .13, [173, 193, 162], .36);
    mountain(g, w, h, tint, mountains[2]);
    glow(g, w * .57, h * .773, w * .55, h * .111, [156, 182, 157], .51);
    glow(g, w * .33, h * .733, w * .34, h * .066, [171, 195, 172], .23);
    grain(g, w, h, 134);
  }

  function foreground(g, w, h, tint) {
    const middle = mountain(g, w, h, tint, mountains[3]);
    trees(g, w, h, middle, 918, mix([29, 52, 48], tint, .07));
    glow(g, w * .59, h * .859, w * .39, h * .082, [128, 160, 139], .28);
    const near = mountain(g, w, h, tint, mountains[4]);
    trees(g, w, h, near, 703, mix([20, 34, 31], tint, .06));

    const base = g.createLinearGradient(0, h * .761, 0, h);
    base.addColorStop(0, rgba(ink, 0));
    base.addColorStop(.43, rgba(ink, .39));
    base.addColorStop(.76, rgba(ink, .9));
    base.addColorStop(.98, rgba(ink));
    g.fillStyle = base;
    g.fillRect(0, h * .761, w, h * .239);
  }

  function makeLayer(g, pw, ph, w, h, paint, tint) {
    const surface = typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(pw, ph)
      : g.canvas.ownerDocument?.createElement('canvas');
    if (!surface) return null;
    surface.width = pw;
    surface.height = ph;
    const brush = surface.getContext('2d');
    brush.scale(pw / w, ph / h);
    paint(brush, w, h, tint);
    return surface;
  }

  return function drawLandscape(g, w, h, colors, phase = 0, level = 0) {
    if (!(w > 0 && h > 0)) return;
    const transform = g.getTransform();
    const pw = Math.max(1, Math.round(w * Math.hypot(transform.a, transform.b)));
    const ph = Math.max(1, Math.round(h * Math.hypot(transform.c, transform.d)));
    const tint = tintFrom(colors?.[0]);
    const key = [w, h, pw, ph, ...tint].join();
    let scene = scenes.get(g.canvas);
    if (scene?.key !== key) {
      scene = {
        key,
        back: makeLayer(g, pw, ph, w, h, background, tint),
        front: makeLayer(g, pw, ph, w, h, foreground, tint)
      };
      scenes.set(g.canvas, scene);
    }

    g.save();
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    if (scene.back) g.drawImage(scene.back, 0, 0, w, h);
    else background(g, w, h, tint);

    const drift = Math.sin(phase * .48);
    const breath = Math.cos(phase * .72);
    const energy = Math.max(0, Math.min(1, level));
    glow(g, w * (.55 + drift * .037), h * (.771 + breath * .012),
      w * .36, h * .064, [182, 205, 178], .18 + energy * .055 + breath * .018);
    glow(g, w * (.72 - drift * .031), h * .824,
      w * .29, h * .054, [152, 182, 163], .1 + energy * .035);

    if (scene.front) g.drawImage(scene.front, 0, 0, w, h);
    else foreground(g, w, h, tint);
    g.restore();
  };
})();
