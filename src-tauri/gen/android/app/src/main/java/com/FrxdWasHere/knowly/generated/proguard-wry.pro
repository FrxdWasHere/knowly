# THIS FILE IS AUTO-GENERATED. DO NOT MODIFY!!

# Copyright 2020-2023 Tauri Programme within The Commons Conservancy
# SPDX-License-Identifier: Apache-2.0
# SPDX-License-Identifier: MIT

-keep class com.FrxdWasHere.knowly.* {
  native <methods>;
}

-keep class com.FrxdWasHere.knowly.WryActivity {
  public <init>(...);

  void setWebView(com.FrxdWasHere.knowly.RustWebView);
  java.lang.Class getAppClass(...);
  int getId();
  java.lang.String getVersion();
  int startActivity(...);
}

-keep class com.FrxdWasHere.knowly.Ipc {
  public <init>(...);

  @android.webkit.JavascriptInterface public <methods>;
}

-keep class com.FrxdWasHere.knowly.RustWebView {
  public <init>(...);

  void loadUrlMainThread(...);
  void loadHTMLMainThread(...);
  void evalScript(...);
}

-keep class com.FrxdWasHere.knowly.RustWebChromeClient,com.FrxdWasHere.knowly.RustWebViewClient {
  public <init>(...);
}
