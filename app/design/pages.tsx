import React from 'react';
import { DesignRequestsScreen } from '../../src/screens/DesignRequests';

/** Design & colors › Add Pages — the web portal's /dealer/design/pages: ask the platform team for a brand-new page on the website (POST /dealer/design-requests, ADD_PAGE). */
export default function DesignPages() {
  return <DesignRequestsScreen mode="pages" />;
}
