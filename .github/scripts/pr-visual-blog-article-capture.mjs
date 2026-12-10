export const BLOG_ARTICLE_CAPTURE_ROUTE = '/blog/the-friday-problem';

export async function navigateBlogArticleCapture(page, expected, timeout) {
  const response = await page.goto(expected.href, {
    waitUntil: 'domcontentloaded',
    timeout,
  });
  if (page.url() !== expected.href)
    throw new Error(`Blog article capture redirected to ${page.url()}`);

  const heading = page.getByTestId('blog-post-page');
  await heading.waitFor({ state: 'visible', timeout });
  await page
    .locator('main article')
    .filter({ has: heading })
    .getByRole('region', { name: 'Article content', exact: true })
    .waitFor({ state: 'visible', timeout });
  return response;
}
