/**
 * Family Pool sign-in gate.
 *
 * Runs as the VISITOR, so Google tells us their email. It holds no data: it
 * signs a five-minute, single-use ticket and hands the visitor to the main app.
 *
 * Script properties: AUTH_SECRET (same value as the main app), APP_URL.
 */
function doGet() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('AUTH_SECRET');
  var appUrl = props.getProperty('APP_URL');
  var email = Session.getActiveUser().getEmail();

  if (!secret || !appUrl) return page_('<p>Sign-in is not set up yet. AUTH_SECRET or APP_URL is missing.</p>');
  if (!email) return page_('<p>Google did not share your email address. Reload and allow access.</p>');

  var body = Utilities.base64EncodeWebSafe(JSON.stringify({
    use: 'ticket',
    email: email,
    exp: Date.now() + 5 * 60 * 1000,
    nonce: Utilities.getUuid()
  }));
  var sig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret));
  var href = appUrl + '?ticket=' + encodeURIComponent(body + '.' + sig);

  // Browsers block automatic top-level redirects from this frame, hence the button.
  return page_('<p>Signed in to Google as<br><b>' + esc_(email) + '</b></p>' +
    '<a target="_top" href="' + esc_(href) + '">Continue to Family Pool</a>');
}

function page_(inner) {
  var css = 'body{font:17px/1.5 system-ui,sans-serif;background:#0f5a4d;color:#fff;margin:0;min-height:100vh;' +
    'display:grid;place-items:center;text-align:center}main{padding:24px}b{overflow-wrap:anywhere}' +
    'a{display:inline-block;margin-top:12px;padding:14px 22px;border-radius:12px;background:#ffd23f;' +
    'color:#17211f;font-weight:700;text-decoration:none}';
  return HtmlService.createHtmlOutput('<style>' + css + '</style><main>' + inner + '</main>')
    .setTitle('Family Pool sign-in')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
