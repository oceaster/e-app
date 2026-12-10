document.documentElement.dataset.theme = location.hash === '#light' ? 'light' : 'dark';
const conversation = document.querySelector('main');
const form = document.querySelector('#chat');
const input = document.querySelector('#message');
const status = document.querySelector('#status');
const send = form.querySelector('[type="submit"]');
const stop = document.querySelector('#stop');
const download = document.querySelector('#download');
const downloadProgress = document.querySelector('#download-progress');
const shareReply = document.querySelector('#share-reply');
const shareForm = document.querySelector('#share');
const shareStatus = document.querySelector('#share-status');
const channel = document.querySelector('#channel');
const sharedText = document.querySelector('#shared-text');
const share = shareForm.querySelector('[type="submit"]');
const cancelShare = document.querySelector('#cancel-share');
let draftReply;
let latestReply = '';
let shareAttempt;
let downloadBytes = 0;

function addMessage(role, text) {
  const article = document.createElement('article');
  article.className = role === 'user' ? 'sent' : 'received';
  const author = document.createElement('strong');
  author.textContent = role === 'user' ? 'You' : 'Dexter';
  const body = document.createElement('p');
  body.textContent = text;
  article.append(author, body);
  conversation.append(article);
  conversation.scrollTop = conversation.scrollHeight;
  return body;
}

window.dexter.onChunk(chunk => {
  if (!draftReply) return;
  status.textContent = '';
  const wasAtBottom = conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 40;
  draftReply.append(chunk);
  if (wasAtBottom) conversation.scrollTop = conversation.scrollHeight;
});
window.dexter.onProgress(({ received, total }) => {
  if (download.hidden) return;
  downloadProgress.hidden = false;
  downloadProgress.max = total;
  downloadProgress.value = received;
  status.textContent = received < total ? 'Downloading Dexter’s local model…' : 'Preparing the downloaded model…';
});

function readyToChat() {
  input.readOnly = false;
  send.disabled = false;
  send.hidden = false;
  download.hidden = true;
  downloadProgress.hidden = true;
  status.textContent = '';
}

function needsDownload(bytes) {
  downloadBytes = bytes;
  input.readOnly = true;
  send.hidden = true;
  download.hidden = false;
  status.textContent = 'Dexter needs a one-time ' + (bytes / 1e9).toFixed(1) + ' GB model download.';
}

try {
  const [history, setup] = await Promise.all([window.dexter.history(), window.dexter.setup()]);
  for (const { role, content } of history) {
    addMessage(role, content);
    if (role === 'assistant') latestReply = content;
  }
  if (setup.error) status.textContent = setup.error;
  else if (setup.bytes) needsDownload(setup.bytes);
  else readyToChat();
  shareReply.disabled = !latestReply;
} catch {
  status.textContent = 'Dexter could not open your conversation on this device.';
}

download.addEventListener('click', async () => {
  download.disabled = true;
  stop.hidden = false;
  status.textContent = 'Checking this computer…';
  try {
    const result = await window.dexter.prepare();
    if (result.ready) {
      readyToChat();
      input.focus();
    } else {
      needsDownload(downloadBytes);
      status.textContent = result.error || 'Download paused. You can resume it here.';
    }
  } catch {
    status.textContent = 'Dexter could not prepare the local model.';
  } finally {
    download.disabled = false;
    stop.hidden = true;
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || send.disabled) return;
  send.disabled = true;
  shareReply.disabled = true;
  input.readOnly = true;
  stop.hidden = false;
  const sent = addMessage('user', text);
  draftReply = addMessage('assistant', '');
  status.textContent = 'Preparing your local reply…';
  try {
    const result = await window.dexter.send(text);
    if (result.error || result.cancelled) {
      sent.closest('article').remove();
      draftReply.closest('article').remove();
      status.textContent = result.error || 'Reply stopped.';
    } else {
      draftReply.textContent = result.reply;
      latestReply = result.reply;
      input.value = '';
      status.textContent = '';
    }
  } catch {
    sent.closest('article').remove();
    draftReply.closest('article').remove();
    status.textContent = 'Dexter could not complete this request.';
  } finally {
    draftReply = undefined;
    send.disabled = false;
    shareReply.disabled = !latestReply;
    input.readOnly = false;
    stop.hidden = true;
    input.focus();
  }
});

stop.addEventListener('click', () => {
  void window.dexter.stop().catch(() => {});
});

function hideShare() {
  shareForm.hidden = true;
  shareReply.disabled = false;
  shareReply.focus();
}

shareReply.addEventListener('click', async () => {
  shareReply.disabled = true;
  share.disabled = true;
  cancelShare.disabled = true;
  shareForm.hidden = false;
  shareStatus.textContent = 'Loading agent channels…';
  sharedText.value = latestReply.slice(0, sharedText.maxLength);
  channel.replaceChildren();
  shareAttempt = undefined;
  try {
    const result = await window.dexter.channels();
    if (result.error || !result.channels.length) {
      shareStatus.textContent = result.error || 'There are no agent channels you can post to.';
      return;
    }
    for (const row of result.channels) channel.add(new Option(row.name, row.id));
    shareStatus.textContent = '';
    share.disabled = false;
    channel.focus();
  } catch {
    shareStatus.textContent = 'Dexter could not load channels from this e-server.';
  } finally {
    cancelShare.disabled = false;
  }
});

cancelShare.addEventListener('click', hideShare);
shareForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (share.disabled) return;
  const destination = channel.value;
  const content = sharedText.value.trim();
  if (!destination || !content) return;
  if (shareAttempt?.channel !== destination || shareAttempt.content !== content) {
    shareAttempt = { channel: destination, content, requestId: crypto.randomUUID() };
  }
  share.disabled = cancelShare.disabled = channel.disabled = sharedText.readOnly = true;
  shareStatus.textContent = 'Posting to the channel…';
  try {
    const result = await window.dexter.share(shareAttempt);
    if (result.shared) {
      const name = channel.selectedOptions[0].textContent;
      hideShare();
      status.textContent = 'Posted to ' + name + '.';
    } else {
      shareStatus.textContent = result.error;
    }
  } catch {
    shareStatus.textContent = 'Dexter could not confirm that the message was posted.';
  } finally {
    share.disabled = cancelShare.disabled = channel.disabled = sharedText.readOnly = false;
  }
});
