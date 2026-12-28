// How the sign-in page of the old blog looks (blog.js): the styles of WordPress's own
// login page, put together and shortened, and two of its small icons.
//
// Taken from WordPress (wp-admin/css/login.css and forms.css, wp-includes/css/buttons.css)
// and from Dashicons, Copyright by the contributors of WordPress, licensed under the GNU
// General Public License, version 2 or later. Used here under version 3 of it.
//
// The logo is not here: it is a trademark, and the license of the code does not cover it.
// An owner who may use it puts it into the story of the company (`logo` in world.js).
// Without one, the name of the blog stands in its place.
const top = (version) => (Number(version.split(".")[0]) < 6 && !version.startsWith("5.9") ? "8%" : "5%");

export const styles = (version, logo) =>
  [
    'input,select,textarea,button{box-sizing:border-box;font-family:inherit;font-size:inherit;font-weight:inherit}input{font-size:14px;margin:0 1px}label{cursor:pointer}',
    'input[type=text],input[type=password]{box-shadow:0 0 0 transparent;border-radius:4px;border:1px solid #8c8f94;background-color:#fff;color:#2c3338;padding:0 8px;line-height:2;min-height:30px}',
    'input[type=text]:focus,input[type=password]:focus,input[type=checkbox]:focus{border-color:#2271b1;box-shadow:0 0 0 1px #2271b1;outline:2px solid transparent}',
    'input[type=checkbox]{border:1px solid #8c8f94;border-radius:4px;background:#fff;color:#50575e;clear:none;cursor:pointer;display:inline-block;line-height:0;height:1rem;margin:-.25rem .25rem 0 0;outline:0;padding:0!important;text-align:center;vertical-align:middle;width:1rem;min-width:1rem;-webkit-appearance:none;box-shadow:inset 0 1px 2px rgba(0,0,0,.1);transition:.05s border-color ease-in-out}',
    'input[type=checkbox]:checked::before{float:left;display:inline-block;vertical-align:middle;content:url(/wp-includes/images/yes.svg);margin:-.1875rem 0 0 -.25rem;height:1.3125rem;width:1.3125rem}',
    '.wp-core-ui .button,.wp-core-ui .button-primary,.wp-core-ui .button-secondary{display:inline-block;text-decoration:none;font-size:13px;line-height:2.15384615;min-height:30px;margin:0;padding:0 10px;cursor:pointer;border-width:1px;border-style:solid;-webkit-appearance:none;border-radius:3px;white-space:nowrap;box-sizing:border-box}',
    '.wp-core-ui .button.button-large{min-height:32px;line-height:2.30769231;padding:0 12px}.wp-core-ui .button,.wp-core-ui .button-secondary{color:#2271b1;border-color:#2271b1;background:#f6f7f7;vertical-align:top}.wp-core-ui p .button{vertical-align:baseline}',
    '.wp-core-ui .button-primary{background:#2271b1;border-color:#2271b1;color:#fff;text-decoration:none;text-shadow:none}.wp-core-ui .button-primary:hover,.wp-core-ui .button-primary:focus{background:#135e96;border-color:#135e96;color:#fff}.wp-core-ui .button-primary:focus{box-shadow:0 0 0 1px #fff,0 0 0 3px #2271b1}',
    'html,body{height:100%;margin:0;padding:0}body{background:#f0f0f1;min-width:0;color:#3c434a;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen-Sans,Ubuntu,Cantarell,"Helvetica Neue",sans-serif;font-size:13px;line-height:1.4}',
    'a{color:#2271b1;transition-property:border,background,color;transition-duration:.05s;transition-timing-function:ease-in-out;outline:0}a:hover,a:active{color:#135e96}a:focus{color:#043959;box-shadow:0 0 0 1px #4f94d4,0 0 2px 1px rgba(79,148,212,.8)}p{line-height:1.5}',
    '.login .message,.login .success,.login #login_error{border-left:4px solid #72aee6;padding:12px;margin-left:0;margin-bottom:20px;background-color:#fff;box-shadow:0 1px 1px 0 rgba(0,0,0,.1)}.login #login_error{border-left-color:#d63638}#loginform p.submit{border:none;margin:-10px 0 20px}.login *{margin:0;padding:0}',
    '.login .button.wp-hide-pw{background:transparent;border:1px solid transparent;box-shadow:none;font-size:14px;line-height:2;width:2.5rem;height:2.5rem;min-width:40px;min-height:40px;margin:0;padding:5px 9px;position:absolute;right:0;top:0}.login .wp-pwd{position:relative}',
    '.dashicons-visibility{display:inline-block;width:20px;height:20px;background:url(/wp-includes/images/visibility.svg) center/20px no-repeat}.login .button.wp-hide-pw .dashicons{width:1.25rem;height:1.25rem;margin-top:4px}',
    '.login form{margin-top:20px;margin-left:0;padding:26px 24px 34px;font-weight:400;overflow:hidden;background:#fff;border:1px solid #c3c4c7;box-shadow:0 1px 3px rgba(0,0,0,.04)}.login form .forgetmenot{font-weight:400;float:left;margin-bottom:0}.login .button-primary{float:right}',
    '#login form p{margin-bottom:0}#login form p.submit{margin:0;padding:0}.login label{font-size:14px;line-height:1.5;display:inline-block;margin-bottom:3px}.login .forgetmenot label{line-height:1.5;vertical-align:baseline}.login h1{text-align:center}',
    `.login h1 a{${logo ? "background-image:url(images/wordpress-logo.svg?ver=20131107);background-size:84px;background-position:center top;background-repeat:no-repeat;height:84px;width:84px;text-indent:-9999px;overflow:hidden;" : ""}color:#3c434a;font-size:20px;font-weight:400;line-height:1.3;margin:0 auto 25px;padding:0;text-decoration:none;outline:0;display:block}`,
    `#login{width:320px;padding:${top(version)} 0 0;margin:auto}.login #nav,.login #backtoblog{font-size:13px;padding:0 24px}.login #nav{margin:24px 0 0}#backtoblog{margin:16px 0;word-wrap:break-word}.login #nav a,.login #backtoblog a{text-decoration:none;color:#50575e}.login #nav a:hover,.login #backtoblog a:hover,.login h1 a:hover{color:#135e96}`,
    '.login form .input,.login input[type=text],.login input[type=password]{font-size:24px;line-height:1.33333333;width:100%;border-width:.0625rem;padding:.1875rem .3125rem;margin:0 6px 16px 0;min-height:40px;max-height:none;background:#fff}.login input.password-input{font-family:Consolas,Monaco,monospace;padding-right:2.5rem}',
    'input::-ms-reveal{display:none}@media screen and (max-height:550px){#login{padding:20px 0}}',
    '@media screen and (max-width:782px){input{font-size:16px}input[type=text],input[type=password]{-webkit-appearance:none;padding:3px 10px;min-height:40px}input[type=checkbox]{height:1.5625rem;width:1.5625rem}input[type=checkbox]:checked::before{width:1.875rem;height:1.875rem;margin:-.1875rem -.3125rem}.wp-core-ui .button,.wp-core-ui .button.button-large{padding:0 14px;line-height:2.71428571;font-size:14px;vertical-align:middle;min-height:40px;margin-bottom:4px}}',
  ].join("");

const icon = (color, path) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path fill="${color}" d="${path}"/></svg>`;
export const ICONS = {
  yes: icon("#3582c4", "M14.83 4.89l1.34.94-5.81 8.38H9.02L5.78 9.67l1.34-1.25 2.57 2.4z"),
  visibility: icon("#2271b1", "M18.3 9.5C15 4.9 8.5 3.8 3.9 7.2c-1.2.9-2.2 2.1-3 3.4.2.4.5.8.8 1.2 3.3 4.6 9.6 5.6 14.2 2.4.9-.7 1.7-1.4 2.4-2.4.3-.4.5-.8.8-1.2-.3-.4-.5-.8-.8-1.1zm-8.2-2.3c.5-.5 1.3-.5 1.8 0s.5 1.3 0 1.8-1.3.5-1.8 0-.5-1.3 0-1.8zm-.1 7.7c-3.1 0-6-1.6-7.7-4.2C3.5 9 5.1 7.8 7 7.2c-.7.8-1 1.7-1 2.7 0 2.2 1.7 4.1 4 4.1 2.2 0 4.1-1.7 4.1-4v-.1c0-1-.4-2-1.1-2.7 1.9.6 3.5 1.8 4.7 3.5-1.7 2.6-4.6 4.2-7.7 4.2z"),
};
