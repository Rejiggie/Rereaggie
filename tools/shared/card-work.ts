export interface CardWork {
  draws: number;
  corners: number;
  instances: number;
  /** Megapixels that were drawn on, left for something else and drawn on again: a chip that draws in tiles puts them away and fetches them. */
  fetched: number;
  sent: number;
  busy: number;
  timed: number;
  width: number;
  height: number;
}

/** Counts in the page what it asks of the graphics card. Runs there, so it may use nothing from outside itself. */
export function countCardWork() {
  const work: CardWork = {
    draws: 0,
    corners: 0,
    instances: 0,
    fetched: 0,
    sent: 0,
    busy: 0,
    timed: 0,
    width: 0,
    height: 0,
  };
  const all = WebGL2RenderingContext.prototype as unknown as Record<string, (...given: unknown[]) => unknown>;
  const before = (name: string, look: (given: unknown[], gl: WebGL2RenderingContext) => void) => {
    const plain = all[name];

    all[name] = function (this: WebGL2RenderingContext, ...given: unknown[]) {
      look(given, this);

      return plain.apply(this, given);
    };
  };
  const extension = 'EXT_disjoint_timer_query_webgl2';
  const timers = new Map<WebGL2RenderingContext, { elapsed: number; disjoint: number } | null>();
  const waiting = new Set<{ gl: WebGL2RenderingContext; query: WebGLQuery }>();
  const timing = new Set<WebGL2RenderingContext>();
  type Target = WebGLFramebuffer | null;

  const targets = new Map<WebGL2RenderingContext, { at: Target; pixels: number }>();
  const drawnOn = new Map<WebGL2RenderingContext, { all: Set<Target>; last?: Target }>();
  const targetOf = (gl: WebGL2RenderingContext) => {
    const target = targets.get(gl) ?? { at: null, pixels: gl.drawingBufferWidth * gl.drawingBufferHeight };

    targets.set(gl, target);

    return target;
  };
  const collect = () => {
    for (const each of waiting) {
      const { gl, query } = each;

      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) continue;

      if (!gl.getParameter(timers.get(gl)!.disjoint)) {
        work.busy += Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
        work.timed++;
      }

      gl.deleteQuery(query);
      waiting.delete(each);
    }
  };
  const plainExtension = all['getExtension'];
  const follow = (gl: WebGL2RenderingContext) => {
    const { at, pixels } = targetOf(gl);
    const drawn = drawnOn.get(gl) ?? { all: new Set<Target>() };

    if (!drawnOn.size) queueMicrotask(() => drawnOn.clear());
    drawnOn.set(gl, drawn);
    if (drawn.last === at) return;
    if (drawn.all.has(at)) work.fetched += pixels / 1e6;

    drawn.all.add(at);
    drawn.last = at;
  };
  const time = (gl: WebGL2RenderingContext) => {
    follow(gl);
    if (timing.has(gl)) return;
    if (!timers.has(gl)) {
      const found = plainExtension.call(gl, extension) as Record<string, number> | null;

      timers.set(gl, found && { elapsed: found['TIME_ELAPSED_EXT'], disjoint: found['GPU_DISJOINT_EXT'] });
    }

    const timer = timers.get(gl);

    if (!timer) return;

    collect();

    const query = gl.createQuery();

    timing.add(gl);
    gl.beginQuery(timer.elapsed, query);
    queueMicrotask(() => {
      gl.endQuery(timer.elapsed);
      waiting.add({ gl, query });
      timing.delete(gl);
    });
  };
  const drawn = (instances: number, gl: WebGL2RenderingContext, corners: number, draws = 1) => {
    time(gl);
    work.draws += draws;
    work.corners += corners / 1000;
    work.instances += instances;
    work.width = gl.drawingBufferWidth;
    work.height = gl.drawingBufferHeight;
  };
  const sizeOf = (given: unknown[]) => {
    const data = given.find(each => ArrayBuffer.isView(each) || each instanceof ArrayBuffer);
    const [offset = 0, length] = given.slice(given.indexOf(data) + 1) as number[];

    if (!data) return 0;
    if (!ArrayBuffer.isView(data)) return data.byteLength;

    const each = (data as Uint8Array).BYTES_PER_ELEMENT ?? 1;

    return length ? length * each : data.byteLength - offset * each;
  };

  // Only one of these timers can run at a time, so the page goes without its own.
  all['getExtension'] = function (this: WebGL2RenderingContext, name: unknown) {
    if (name === extension) return null;

    const found = plainExtension.call(this, name) as WEBGL_multi_draw | null;

    if (name === 'WEBGL_multi_draw' && found && !Object.hasOwn(found, 'multiDrawElementsWEBGL')) {
      const plain = found.multiDrawElementsWEBGL;

      found.multiDrawElementsWEBGL = (...given: Parameters<typeof plain>) => {
        const [, counts, from, , , , many] = given;
        let corners = 0;

        for (let nth = 0; nth < many; nth++) corners += (counts as Int32Array)[from + nth];
        drawn(1, this, corners, many);
        plain.apply(found, given);
      };
    }

    return found;
  };
  before('bindFramebuffer', ([target, framebuffer], gl) => {
    if (target !== gl.READ_FRAMEBUFFER) targetOf(gl).at = framebuffer as Target;
  });
  before('viewport', ([, , width, height], gl) => {
    targetOf(gl).pixels = Number(width) * Number(height);
  });
  for (const name of ['clear', 'blitFramebuffer']) before(name, (_, gl) => time(gl));
  before('drawArrays', (given, gl) => drawn(1, gl, Number(given[2])));
  before('drawElements', (given, gl) => drawn(1, gl, Number(given[1])));
  before('drawArraysInstanced', ([, , corners, many], gl) =>
    drawn(Number(many), gl, Number(corners) * Number(many)),
  );
  before('drawElementsInstanced', ([, corners, , , many], gl) =>
    drawn(Number(many), gl, Number(corners) * Number(many)),
  );
  for (const name of ['bufferData', 'bufferSubData']) before(name, given => (work.sent += sizeOf(given)));
  for (const name of ['texImage2D', 'texSubImage2D', 'texSubImage3D'])
    before(name, given => {
      const data = given.at(-1);

      if (ArrayBuffer.isView(data)) work.sent += data.byteLength;
      else if (data && typeof data === 'object' && 'width' in data && 'height' in data)
        work.sent += Number(data.width) * Number(data.height) * 4;
    });

  (window as unknown as { cardWork: CardWork }).cardWork = work;
}
