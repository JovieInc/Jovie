import { Avatar } from '../../molecules/Avatar/Avatar';
import styles from './account-menu.module.css';

export const ACCOUNT_MENU_HEADER_ROW_CLASS = styles.header;

export interface AccountMenuHeaderProps {
  readonly displayName: string;
  readonly userInitials: string;
  readonly userImageUrl: string | undefined;
  readonly formattedUsername: string | null;
  readonly planName: string | null;
}

export function AccountMenuHeader({
  displayName,
  userInitials,
  userImageUrl,
  formattedUsername,
  planName,
}: AccountMenuHeaderProps) {
  const detail = [formattedUsername, planName].filter(Boolean).join(' · ');
  return (
    <>
      <Avatar
        src={userImageUrl}
        alt=''
        name={displayName || userInitials}
        size='lg'
        className='shrink-0'
      />
      <span className='min-w-0 flex-1 text-start'>
        <span
          title={displayName}
          className='block truncate text-sm font-semibold leading-5'
        >
          {displayName}
        </span>
        {detail && (
          <span title={detail} className={styles.detail}>
            {detail}
          </span>
        )}
      </span>
    </>
  );
}
