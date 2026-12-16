/* Used by the instance chrome and by e-app for frames outside the instance origin. */
function hasPlayingVideo(root, includeFrames = true) {
  const doc = root.ownerDocument || root;
  const samples = doc[Symbol.for('easter.videoPlaybackSamples')] ??= new WeakMap();
  for (const video of root.querySelectorAll('video')) {
    if (video.paused || video.ended || video.seeking || video.readyState < video.HAVE_FUTURE_DATA || !video.videoWidth) {
      samples.delete(video);
      continue;
    }
    const time = video.currentTime;
    const frames = video.getVideoPlaybackQuality().totalVideoFrames;
    const previous = samples.get(video);
    samples.set(video, { time, frames });
    if (time !== (previous?.time ?? 0) || frames !== (previous?.frames ?? 0)) return true;
  }
  for (const element of root.querySelectorAll('*')) {
    if (element.shadowRoot && hasPlayingVideo(element.shadowRoot, includeFrames)) return true;
    if (includeFrames && element.localName === 'iframe' && element.contentDocument &&
        hasPlayingVideo(element.contentDocument)) return true;
  }
  return false;
}

if (typeof module === 'object' && module.exports) module.exports = hasPlayingVideo;
