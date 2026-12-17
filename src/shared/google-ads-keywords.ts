// Google Ads rejects the entire task if any keyword has unsupported characters.
export function isAdsKeyword(keyword: string): boolean {
  return (
    Boolean(keyword.trim()) &&
    keyword.length <= 80 &&
    keyword.split(/\s+/).length <= 10 &&
    !/[!@%,*(){}<>|^~;=?`]|\p{Extended_Pictographic}/u.test(keyword)
  );
}
