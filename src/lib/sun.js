/**
 * Where the sun is over downtown Austin right now. Returns its altitude above the horizon and its hour angle
 * (negative before solar noon), both in degrees. Accurate to a fraction of a degree, which is plenty for a sky.
 * Kept dependency-free: the page inlines this file to pick a theme before first paint.
 */
export function austinSun(date) {
  var rad = Math.PI / 180;
  var lat = 30.2672;
  var lon = -97.7431;
  var d = date.getTime() / 86400000 - 10957.5; // days since J2000
  var g = (357.529 + 0.98560028 * d) * rad;
  var L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  var e = (23.439 - 0.00000036 * d) * rad;
  var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / rad;
  var dec = Math.asin(Math.sin(e) * Math.sin(L));
  var gmst = (18.697374558 + 24.06570982441908 * d) * 15;
  var ha = ((((gmst + lon - ra) % 360) + 540) % 360) - 180;
  var alt = Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha * rad)) / rad;
  return { alt: alt, ha: ha };
}
