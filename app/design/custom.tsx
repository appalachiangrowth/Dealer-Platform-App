import React from 'react';
import { DesignRequestsScreen } from '../../src/screens/DesignRequests';

/** Design & colors › Build Your Own Theme — the web portal's /dealer/design/custom: colors, a description or voice note, and images (POST /dealer/design-requests, CUSTOM_THEME). */
export default function DesignCustom() {
  return <DesignRequestsScreen mode="custom" />;
}
