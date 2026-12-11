import React from 'react';
import { DesignRequestsScreen } from '../../src/screens/DesignRequests';

/** Themes & Designs › Add Custom Design / Theme — the web portal's /dealer/design/custom (POST /dealer/design-requests, CUSTOM_THEME). */
export default function DesignCustom() {
  return <DesignRequestsScreen mode="custom" />;
}
