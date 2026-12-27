export const ChatUsageAlert = ({
  children,
  suppressWarning,
}: {
  children: React.ReactNode;
  suppressWarning?: boolean;
}) => (
  <>
    {suppressWarning ? null : <div data-testid='chat-usage' />}
    {children}
  </>
);
