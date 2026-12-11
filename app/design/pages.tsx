import React from 'react';
import { DesignRequestsScreen } from '../../src/screens/DesignRequests';

/** Themes & Designs › Add Pages — the web portal's /dealer/design/pages (POST /dealer/design-requests, ADD_PAGE). */
export default function DesignPages() {
  return <DesignRequestsScreen mode="pages" />;
}
