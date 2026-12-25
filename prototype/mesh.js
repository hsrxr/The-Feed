// Parametric point clouds for the reader. Only the camera moves during a swipe.
(() => {
  const { sin, cos, PI } = Math;
  const tau = 2 * PI;

  // Each surface is sampled once. (x,y,z) are right, down, toward the viewer.
  // Brightness is specified in material space so highlights follow the folds.
  const shapes = [
    surface => {
      for (let layer = 0; layer < 4; layer++) {
        surface(121, 102, (s,t) => {
          const u = s*2-1, v = t*2-1;
          const a = 3.15*u+1.45*v+.5*layer;
          const b = 2.85*v-1.5*u-.35*layer;
          const ripple = .157*sin(a)+.126*cos(b)+.038*sin(1.55*(a+b));
          const shade = layer===0 ? 1 : Math.max(.10, Math.min(1, (u+v)*1.2+.75));
          const edge = s===0 || s===1 || t===0 || t===1;
          return [u-v-.04*(u+v), (u+v)*.255+(layer-1.5)*.56+ripple*.78, (u+v)*.64-layer*.08,
            shade * (edge ? 2.5 : 1.02+.62*cos(a-.5)+.48*sin(b+.8)+.21*cos(a+b))];
        });
      }
    },
    surface => {
      // A tube follows a figure eight. Its cross section twists around the tangent.
      surface(440, 88, (s,t) => {
        const a = tau*s, b = tau*t;
        const dx = 1.42*cos(a), dy = 1.36*cos(2*a), dz = -.86*sin(a);
        const length = Math.hypot(dx,dy), norm = Math.hypot(length,dz);
        const r = .37+.055*sin(3*a-b);
        const c = r*cos(b), h = r*sin(b);
        return [
          1.42*sin(a) - (c*dy+h*dx*dz/norm)/length,
          .68*sin(2*a) + (c*dx-h*dy*dz/norm)/length,
          .86*cos(a)+h*length/norm,
          .73+.49*sin(b+.7*sin(3*a))+.32*cos(2*b-3*a)
        ];
      });
    },
    surface => {
      // A ruffled annulus.
      surface(350, 96, (s,t) => {
        const a = tau*s, b = tau*t, wave = 3*a+.5*sin(b);
        const r = 1.22+.42*cos(b)+.16*sin(wave);
        const h = .37*sin(b)+.33*cos(wave);
        return [r*cos(a), .49*r*sin(a)+.87*h, .87*r*sin(a)-.49*h,
          .76+.48*cos(b+1.1)+.32*sin(wave-b)];
      });
    },
    surface => {
      // A pair of helical ribbons crossing at different depths.
      for (const side of [-1,1]) {
        surface(208, 76, (s,t) => {
          const a = (s-.5)*6.9, b = (t-.5)*1.35;
          const twist = 1.1*a+.9*b+side*.55;
          return [a*.5+.19*b*sin(a), side*.53*sin(a)+b*cos(twist),
            side*.68*cos(a)+b*sin(twist),
            .80+.55*cos(3*b+a)+.31*cos(twist-.9)];
        });
      }
    },
    surface => {
      // A globe cut into floating, tilted slices.
      for (let band=0; band<7; band++) {
        surface(242, 18, (s,t) => {
          const a = tau*s, b = (band+t-3.5)*.43;
          const r = cos(b), x = r*cos(a), z = r*sin(a);
          const y = sin(b)*.8+.075*(band-3)+.1*z;
          return [.80*x+.60*y, -.60*x+.80*y, z,
            (t===0 || t===1 ? 1.9 : .95)+.45*sin(a+.6)+.23*cos(3*a-2*b)];
        });
      }
    }
  ];

  const geometry = new Map();
  function points(index) {
    if (!geometry.has(index)) {
      const patches = [];
      let size = 0;
      shapes[index]((cols,rows,sample) => {
        patches.push({cols, rows, sample});
        size += (cols+1)*(rows+1)*4;
      });
      const vertices = new Float32Array(size);
      let offset = 0;
      for (const {cols,rows,sample} of patches) {
        for (let i=0; i<=cols; i++) {
          for (let j=0; j<=rows; j++) {
            const p = sample(i/cols,j/rows);
            vertices[offset++] = p[0];
            vertices[offset++] = p[1];
            vertices[offset++] = p[2];
            vertices[offset++] = Math.max(.055, p[3]);
          }
        }
      }
      geometry.set(index,vertices);
    }
    return geometry.get(index);
  }

  const buffers = new WeakMap();
  function draw(canvas, variant=0, phase=0) {
    const ctx = canvas.getContext("2d");
    const {width:w, height:h} = canvas.getBoundingClientRect();
    if (!ctx || w<2 || h<2) return;
    const ratio = Math.min(2.5,Math.max(2,window.devicePixelRatio || 1),1120/w,800/h);
    const width = Math.round(w*ratio), height = Math.round(h*ratio);
    if (width<=4 || height<=4) return;
    let image = buffers.get(canvas);
    if (!image || image.width!==width || image.height!==height) {
      canvas.width = width;
      canvas.height = height;
      image = ctx.createImageData(width,height);
      buffers.set(canvas,image);
    }
    const data = image.data;
    data.fill(0);
    const cloud = points(Math.abs(Math.trunc(variant))%shapes.length);
    const angle = Math.min(1,Math.max(-1,phase))*.18;
    const c = cos(angle), s = sin(angle), ct = cos(angle*.52), st = sin(angle*.52);
    let left=Infinity, right=-Infinity, top=Infinity, bottom=-Infinity;
    for (let i=0; i<cloud.length; i+=4) {
      const x = c*cloud[i]+s*cloud[i+2];
      const y = ct*cloud[i+1]+st*(c*cloud[i+2]-s*cloud[i]);
      left = Math.min(left,x);
      right = Math.max(right,x);
      top = Math.min(top,y);
      bottom = Math.max(bottom,y);
    }
    const scale = Math.min((width-4)/(right-left),(height-4)/(bottom-top))*.96;
    const ox = (width-scale*(left+right))*.5, oy = (height-scale*(top+bottom))*.5;
    const strength = Math.min(3,(right-left)*(bottom-top)*scale*scale/253000)*555;

    // Bilinear sub-pixel dots, accumulated additively into a single transparent
    // frame. Dense silhouettes naturally form brighter seams at grazing angles.
    for (let i=0; i<cloud.length; i+=4) {
      const z = c*cloud[i+2]-s*cloud[i];
      const x = ox+scale*(c*cloud[i]+s*cloud[i+2]);
      const y = oy+scale*(ct*cloud[i+1]+st*z);
      const ix = x|0, iy = y|0, dx = x-ix, dy = y-iy;
      const luminosity = strength*cloud[i+3]*Math.max(.18,.85+.41*(ct*z-st*cloud[i+1]));
      const p = (iy*width+ix)*4, q = p+width*4;
      const a = luminosity*(1-dy), b = luminosity*dy;
      data[p]=data[q]=data[p+4]=data[q+4]=245;
      data[p+1]=data[q+1]=data[p+5]=data[q+5]=248;
      data[p+2]=data[q+2]=data[p+6]=data[q+6]=255;
      data[p+3] += a*(1-dx);
      data[p+7] += a*dx;
      data[q+3] += b*(1-dx);
      data[q+7] += b*dx;
    }
    ctx.putImageData(image,0,0);
  }

  window.FeedMesh = {draw, count:shapes.length};
})();
