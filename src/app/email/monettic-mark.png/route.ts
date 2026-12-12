// The Monettic mark for emails (email clients do not show SVG). 204×168, shown at 34×28.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAMwAAACoCAMAAACbmfGMAAACQFBMVEVMaXE/n99BnNtBnNxVqv8/f79BndtAm9tAnNtGntdBm9tB" +
  "nNtCnN5AnNtBnNxFotpAm9tAnN1AnNwA//9BnNxAm9xBnN1Bm9xAnNxAnNtAnNtCnN5Am9xAoM9AnNxAm9tAm9xAnNxAnNtAnNw/" +
  "nN1Am9tAnNxBm9tAm9tAm9xAm9xAnN0/m9tAm9xAm9xAnNw/ndxBnNxBnNw8ndpAnNtIkdpAnNtBm9tBnNs+mtxAnNxBnNxBnNxA" +
  "nNxAnNxBnNtBm9tAm9s+ndxBm9xDndk/m9tBm9tBm9tAm9tBnNxBnNxAndlAnNtBnNz///9/vOdaqeGhzu7t9vzw9/ym0e/+//9C" +
  "ndxEnt3A3vNGn91IoN71+v3+/v/8/f76/P5CnNxOo9/d7vmXyexLod7p8/tQpN+62/L3+/3y+P2y1/H4/P6OxOqUyOzi8PqDvuj9" +
  "/v/s9ftKod56uudWp+BNot7b7Phts+RSpd+02PFgrOKm0O/0+f2s1PBVpuDx+PxxteXP5vbW6veHwOnC3/RXqOBireLR5/bU6Pdn" +
  "sONcquGfze3l8fqBvejv9/ygzu7g7/ns9fzH4vVUpt+32vJlr+PJ4/XE4PSo0u/n8/uMw+rM5PZ8u+e73POv1fB0tuWKwul7uudz" +
  "tuVrsuTj8fqAveijz+6by+3Y6/idzO10t+XV6feu1fDN5fagze2p0u+RxuuJwemQxeuYyezB3/RjreKn0e/S6PdqseRUpuCFv+jq" +
  "9Pt1t+a22fJoseNfrOH2+v1nzvX0AAAATXRSTlMACOfzAwRde/4KKpEPu88Na1v5Ab92aEyVT/US5QVi4KLE6EUtrrLanvbyNEiP" +
  "ZsIw3fsVyge2gKAop6uwbarv99AkSiJk0oj8uOM38KltxUAAAAAJcEhZcwAACxMAAAsTAQCanBgAAAXcSURBVHja7d35XxNHFADw" +
  "FQIm3CAqIijl/uBZW6232NZe9o2RlkTCfYmC4AFKRaiKghQVBazWs7bVWm211t73v9YQIGQms0d+ynvTfT/CvvnsN9lsZt9O9mma" +
  "PBy7t2Ull+THAqqIzS9Jztq226FFEKnxxWWAON4vjndZpBRuzAb0EVuaYIGydqsTSISzaK0JJSnxHSATzrylRpaV+UAqYgp0KXGv" +
  "OYFYOBNz5RbXu0AwNkjPa0tfApLx6iuS75YUIBpvJYmWeWuAbGTOEzCbgXDk8ZbVQDqWhVoSymljskPmNgsygXisWRDELAPyER88" +
  "k8XQx+TMntHSQIFYNG3JXa4CZnlcALMElIjFAcwWNTDbA9djGWpgylPVOcoAlvgxiapgVvkxO1XBpPivlTNUwWQ4tNdBmXhTe0Md" +
  "zEotXh1MuhoTs9np2UJ1MAu1+epg5tsYG2NjbIyNsTE2xsZYCp+bi4GIBzjP5Z+PKmYP46J9IsL8kzVcfgUmDOuLMH8/Q4ypbogo" +
  "3V2LGcO+iSj9I4Ya8/HRCLK7a3Fj2KEIsr9lyDF/eC0n97Zjx7CblpN/ZugxF62+NQ3V+DGsy2LuGCOAaay3lNp8gAKGHbOU+jUj" +
  "gTlrJbPqKg0MO20h8xAjgrllnuhtoYJhf5smdjAymHNmeZ6v6GAqh0zyBhkdDNtv8sZcoYQ5/Ilh2gNGCcMOGmXVH9fJuuyWhy+6" +
  "mLrfDLKOsQhjT3Qx7IZB1i/UMG2tukn3GDUMe6qbdIYe5kCzTs6XjALmFL8HTTo543wRtB0npp/XVFRJU65V8ufwD3Bi9vbxu9Ah" +
  "TTnHbVPrxopp+Ne8tCGUyicBKwb6+X34XZJxh9ui5iRezAT/ab7iMSuV7wO8GDjI78Rts1L5NcwY4YU/a1IqHwce0/ahPIaighHv" +
  "Hn0hbH+X//cJAYPoEmAK8w9/svrOsFQe+C9iDPwY/trPxQ1JSQozRviCv25QKp/+RGHGwKd8aeOnkK33ysq4qDHCpPiObql8psCO" +
  "GiNcroSUNoRS+QMggLmnU9rwXeb+3umhgIELfGljQF4qHwQSmPv8Xj+buYdxhPtri5cGRiiLzZQ2OnQudpBjoIvf7zFJqXzuMhQ7" +
  "xtMZXtp4rrf2ATsGPuf3/EVYqTxkVQp6jPcz/pjywSXd9ULoMfC9+GnnzwnVPZQw4nlYKBY+BEoYaBIW1enXoQlgfEaX9v1ACwOj" +
  "+pa6AWqYnlPM2l01ChjoY9bud5LAtLZZuxNNAiPWaoMV2SGKmLC1scGKLEFM2Krl6RgRtgr9em3Hi3HL3ppxcQhuht2AFiPWaiVV" +
  "QRDuo/+JFyPcWJqKM2FD/GV5YUd0McItP1klXZjFVbfixYyIlifhQ/zKbXAXL0ao1UoX1nq5eU/lJbyYExaWPE/y6wLuo8XAMLen" +
  "0pf9tDBDeOjDinksq8jyUd8oHItHmtw4MfAoZIPn8kG6wr+NWi5c3zcTmDC3JRVZITxPDK5KKzFhQg6iH/RGGTlMBDN3EFXof7BH" +
  "qWCCReYm/WE8t4hgZmu1hr8TbD5OBDPzG4ZRw4F6G2lgpmu1oRVZWfQM08AEfvdj+qtn71gNBQy88E+5es0He9xJAeNfANBvZbSq" +
  "pqv4MfC0rtvaeFU3hyuxYxqeWR+ye3DyUXVUMNxjJwxKK54Ixz06ERzVfiCIjbExNsbG2BgbY2P+pxilHteq1IN0lXrEsVIPn1bq" +
  "seAOlR7YrtSj9LVVoFCTA2XaT0y1OUkqB3Uag2jb1cBsDvSfWaxSM504JdocvTzd5khbpAJm9WxrsBz6lvfWzzY6i1dhkqlkOz0t" +
  "IZu2JXtTaNvGXaBOC0pNy6Ns2Sh0Os1NpmvJXB/WS5tsQ92UVLVbHfubUG+gaCl2yVtqOyi2B4/T7XZeQKznaU6BURt619vr6FDW" +
  "JaZqxlFYRORYc24p1MwjobQMP6WsdJNmLVzpW3dgluwoSndpEYRjRVpWcklMLC5FbExJclbaCofOTv8HfmZNI1gQDuMAAAAASUVO" +
  "RK5CYII=",
  "base64",
);

export function GET() {
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
