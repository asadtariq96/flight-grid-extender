// Fixtures that mirror the real wire format closely enough to test against.
//
// Shapes were taken from a live `GetCalendarGrid` exchange: an XSSI guard line,
// newline-delimited JSON records, and a payload whose second element carries
// `[departure, return, [[_, price]]]`.

export const priceCell = (departure, returnDate, price) => [departure, returnDate, [[null, price]]];

/** The decoded inner payload, i.e. JSON.parse(JSON.parse(f.req)[1]). */
export function makeInner({
  departureStart = '2026-03-01',
  departureEnd = '2026-03-14',
  returnStart = '2026-03-01',
  returnEnd = '2026-03-14',
  breadcrumbs = true,
} = {}) {
  const head = breadcrumbs ? [{}, null, 1, 'search-id', [], null, null, null, null, null] : [null];
  return [...head, [departureStart, departureEnd], [returnStart, returnEnd]];
}

/** A `f.req`-style form body, encoded the way the page sends it. */
export function makeBody({
  departureStart,
  departureEnd,
  returnStart,
  returnEnd,
  at = 'AF1Qip-at-token',
  extra = {},
} = {}) {
  const inner = makeInner({ departureStart, departureEnd, returnStart, returnEnd });
  const params = new URLSearchParams();
  params.set('f.req', JSON.stringify([null, JSON.stringify(inner)]));
  if (at) params.set('at', at);
  params.set('hl', 'en-GB');
  params.set('gl', 'FI');
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.toString();
}

export function makeTemplate(options = {}) {
  return {
    url: 'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarGrid&_reqid=1234&rt=c',
    headers: {
      'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'x-same-domain': '1',
      'x-goog-ext-259736195-jspb': '["fi","fi","EUR",2]',
      'x-goog-batchexecute-bgr': '["GetCalendarGrid"]',
      'user-agent': 'test',
    },
    body: makeBody(options),
  };
}

/** Wrap cells in a `batchexecute` response body. */
export function makeWrbResponse(cells, { shape = 'list', guard = true, extraRecords = [] } = {}) {
  const payload = shape === 'single' ? [null, cells[0]] : [null, cells];
  const record = JSON.stringify([
    ['wrb.fr', 'GetCalendarGrid', JSON.stringify(payload), null, null, null, 'generic'],
  ]);
  const lines = [record, '28', JSON.stringify([['di', 42]]), '25', ...extraRecords];
  return `${guard ? ")]}'\n" : ''}\n${lines.join('\n')}\n`;
}

/** Minimal `Response` stand-in for fetch stubs. */
export function jsonResponse(text, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    text: async () => text,
  };
}
