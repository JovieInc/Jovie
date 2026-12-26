import Image from 'next/image';
import {
  artistPath,
  imageSource,
  localPath,
  type MessageProps,
  messageStylesheet,
} from '@/lib/html/message';

export function Message({
  title,
  message,
  primary,
  secondary,
  artist,
}: MessageProps) {
  const photo = imageSource(artist?.avatar ?? null);
  return (
    <main className='jovie-message'>
      <link rel='stylesheet' href={messageStylesheet} precedence='default' />
      <h1 className='text-balance'>{title}</h1>
      <p>{message}</p>
      <div className='message-actions'>
        {primary &&
          ('submit' in primary ? (
            <form method='post'>
              <button type='submit' className='press'>
                <span>{primary.label}</span>
              </button>
            </form>
          ) : (
            <a href={localPath(primary.href)}>
              <span>{primary.label}</span>
            </a>
          ))}
        {secondary && <a href={localPath(secondary.href)}>{secondary.label}</a>}
      </div>
      {artist && (
        <a
          className='message-rise'
          href={artistPath(artist)}
          aria-label={`Open Page for ${artist.name}`}
        >
          <span className='message-artist'>
            {photo && (
              <Image
                width={92}
                height={92}
                unoptimized
                className='message-blur'
                src={photo}
                alt=''
              />
            )}
            <span className='message-profile'>
              {photo ? (
                <Image
                  width={92}
                  height={92}
                  unoptimized
                  className='message-avatar'
                  src={photo}
                  alt=''
                />
              ) : (
                <span className='message-avatar'>
                  {Array.from(artist.name)[0]}
                </span>
              )}
              <span className='message-name'>{artist.name}</span>
              <small>jov.ie/{artist.handle}</small>
              <span className='message-tools' />
              {artist.release && (
                <span className='message-record'>
                  <Image
                    unoptimized
                    src={artist.release.artwork}
                    alt=''
                    width={130}
                    height={130}
                  />
                  <span>
                    {artist.release.title}
                    <small>{artist.release.details}</small>
                  </span>
                </span>
              )}
            </span>
          </span>
        </a>
      )}
    </main>
  );
}
