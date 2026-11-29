# Economic series API
POST /v1/economics/series with JSON { "country":"RUS", "indicator":"growth", "start":1991, "end":2024, "confirm_public_search":true }.
Supported indicators: gdp, growth, inflation, population, unemployment, investment. Annual WDI observations only. Missing observations are null, never zero. Shares the existing catalog admission quota and opt-in switch. No live model invocation. The browser integration is not yet implemented. Source data may be revised; retrieval time is not the publication date.
