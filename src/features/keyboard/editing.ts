type PlainField = HTMLInputElement | HTMLTextAreaElement;
const plain = (node:HTMLElement):node is PlainField =>
  node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;

const privateField = /password|passwd|secret|token|captcha|one.time|access.key|api.key|username|account|auth.code|user.id|student.no|student.id|login|bank|phone|mobile|email|credential|payment|credit|bank|card.number|cc-|(^|[^a-z])(otp|pwd|pin|cvv|cvc)([^a-z]|$)|账号|学号|工号|手机|邮箱|帐号|账户|用户名|密码|口令|密钥|验证码|认证码|支付|银行卡|卡号|身份证|학번|비밀번호|인증번호|계정|پارول/i;

/** 只用控件元数据判定类型。敏感控件不读取值、光标或输入事件。 */
export function canEdit(node:EventTarget|null):node is HTMLElement {
  if (!(node instanceof HTMLElement) || !node.isConnected ||
    /^\/(?:$|(?:auth|login|register|payment|checkout|reset-password)(?:\/|$))/.test(location.pathname) ||
    node.closest('[inert],[aria-disabled="true"],[aria-readonly="true"],[data-private],[data-no-keyboard]')) return false;
  if (plain(node)) {
    if (node.matches(':disabled') || node.readOnly) return false;
    if (node instanceof HTMLInputElement && !['text','search'].includes(node.type)) return false;
    if (node.form?.querySelector('input[type=password],input[autocomplete="one-time-code"]')) return false;
  } else if (!node.isContentEditable || node.parentElement?.isContentEditable) return false;
  const labels=plain(node)?Array.from(node.labels??[],label=>label.textContent).join(' '):'';
  return !privateField.test(['id','name','aria-label','placeholder','data-placeholder','autocomplete']
    .map(key=>node.getAttribute(key)).concat(labels).join(' '));
}

function previousBoundary(value:string,end:number){
  if(!end) return 0;
  const prefix=value.slice(0,end);
  if(typeof Intl.Segmenter!=='function') return end-(Array.from(prefix).pop()?.length??0);
  const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(prefix);
  return segments.containing(end-1)?.index??0;
}

/** 输入仅来自界面按键。保留原有 beforeinput 限制、选区和 React 的 input 更新。 */
export function edit(node:HTMLElement,text:string,erase=false):boolean {
  if(!canEdit(node))return false;
  if(document.activeElement!==node)node.focus({preventScroll:true});
  if(document.activeElement!==node)return false;
  const inputType=erase?'deleteContentBackward':text==='\n'?'insertLineBreak':'insertText';
  const init={bubbles:true,inputType,data:erase?null:text};
  if(!node.dispatchEvent(new InputEvent('beforeinput',{...init,cancelable:true})))return false;
  if(plain(node)){
    const end=node.selectionEnd??node.value.length;
    let start=node.selectionStart??end;
    if(erase && start===end) start=previousBoundary(node.value,end);
    if(node.maxLength>=0 && node.value.length-end+start+text.length>node.maxLength) return false;
    node.setRangeText(text,start,end,'end');
    node.dispatchEvent(new InputEvent('input',init));
    return true;
  }
  const selection=window.getSelection();
  if(!selection?.rangeCount || !node.contains(selection.anchorNode) || !node.contains(selection.focusNode)) return false;
  const range=selection.getRangeAt(0);
  if(erase && range.collapsed && range.endContainer.nodeType===Node.TEXT_NODE && range.endOffset>0){
    range.setStart(range.endContainer,previousBoundary(range.endContainer.textContent??'',range.endOffset));
  }
  // 富文本沿用浏览器的编辑历史和原编辑器的 onInput，禁止写入 HTML 或读取剪贴板。
  return document.execCommand(erase?'delete':text==='\n'?'insertLineBreak':'insertText',false,text);
}
