/** Trimmed-down versions of real-world event page shapes. */

export const jsonLdGraphPage = `<!doctype html><html><head>
<title>Tickets | Somewhere</title>
<link rel="canonical" href="https://tix.example.com/e/burna-boy-live-lagos?utm_source=ig">
<meta property="og:title" content="OG title should lose to JSON-LD">
<script type="application/ld+json">{ this is not json }</script>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
  {"@type":"Organization","name":"Tix"},
  {"@type":"MusicEvent","name":"Burna Boy Live &amp; Direct","startDate":"2027-01-10T19:00:00+01:00",
   "image":["https://cdn.tix.example.com/burna.jpg"],
   "location":{"@type":"Place","name":"Eko Convention Centre",
     "address":{"@type":"PostalAddress","streetAddress":"Plot 1415 Adetokunbo Ademola St","addressLocality":"Victoria Island","addressRegion":"Lagos","addressCountry":"NG"}}}
]}
</script></head><body></body></html>`;

export const noOffsetPage = `<html><head><script type="application/ld+json">
[{"@type":"Event","name":"Basketmouth Uncensored","startDate":"2027-03-01T18:30",
  "location":{"@type":"Place","name":"Transcorp Hilton","address":"1 Aguiyi Ironsi St, Maitama, Abuja"}}]
</script></head></html>`;

export const dateOnlyPage = `<html><head><script type="application/ld+json">
{"@type":"Festival","name":"Lagos Jollof Fest","startDate":"2027-04-12","location":"Muri Okunola Park, Lekki"}
</script></head></html>`;

export const ogOnlyPage = `<html><head>
<title>Ignored when og:title exists</title>
<meta property="og:title" content="Davido Timeless Night - Comedy Special">
<meta property="og:image" content="/img/davido.png">
<meta property="og:url" content="https://www.events.example.ng/davido-timeless/">
</head><body>hello</body></html>`;

export const notAnEventPage = `<html><head><meta name="description" content="just a blog"></head><body></body></html>`;
