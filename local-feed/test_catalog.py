"""Network-independent regression tests of source-specific extraction."""

import json
import unittest
from html import escape
from unittest.mock import patch
from urllib.request import Request

import catalog


def scrape(key, body):
    name, category, url, kind = catalog.CATALOG[key]
    if not isinstance(body, (str, list)):
        body = json.dumps(body)
    responses = body if isinstance(body, list) else [body]
    with patch.object(catalog, "_read", side_effect=[s.encode() for s in responses]):
        return catalog.fetch_extra(url, kind, name, category)


class CatalogTests(unittest.TestCase):
    def test_research_index_includes_articles_not_navigation(self):
        rows = scrape("anthropic-research", """
            <a href="/research/team/agents">Team</a>
            <a href="https://example.org/research/paper">Other</a>
            Dec 10, 2026 <a href="/institute/study">Study</a>
            Dec 23, 2026 <a href="/research/paper">Paper</a>
            <a href="/research/paper">Read more</a>""")
        self.assertEqual([r["highlight"] for r in rows], ["Paper", "Study"])
        self.assertEqual(rows[0]["published_at"][:10], "2026-12-23")

    def test_yc_public_job_attributes(self):
        jobs = [{"companyName": "Example", "title": "Intern", "type": "Internship",
                 "url": "/companies/example/jobs/id-dev", "visa": "US only"},
                {"type": "Internship", "url": "//other.example"}]
        payload = escape(json.dumps({"props": {"jobPostings": jobs}}))
        rows = scrape("yc-internships", f'<div data-page="{payload}"></div>')
        self.assertEqual([r["highlight"] for r in rows], ["Example · Intern"])
        self.assertIn("US only", rows[0]["content"])
        self.assertIn("截止时间未知", rows[0]["content"])
        self.assertEqual(rows[0]["published_at"], "")

    def test_ask_hn(self):
        rows = scrape("ask-hn", {"hits": [{"objectID": "123", "title": "Ask HN", "story_text": "Why?"},
                                           {"objectID": "1&other=2", "title": "Bad"}]})
        self.assertEqual([r["source_url"] for r in rows], ["https://news.ycombinator.com/item?id=123"])
        self.assertEqual(rows[0]["content"], "Why?")

    def test_yc_past_seasons(self):
        titles = ["Intern Summer 2020", "2020 Summer Intern", "Fall 2019/Summer 2020", "now and Summer 2020"]
        jobs = [{"title": title, "type": "Internship", "url": f"/companies/example/jobs/{i}"}
                for i, title in enumerate(titles)]
        payload = escape(json.dumps({"props": {"jobPostings": jobs}}))
        rows = scrape("yc-internships", f'<div data-page="{payload}"></div>')
        self.assertEqual([r["highlight"] for r in rows], [titles[-1]])
        self.assertIn("未核实", rows[0]["content"])

    def test_public_listings(self):
        rows = scrape("superlinear-articles", """
          <li>2025/04/01<a href="/articles/old">旧文章</a></li>
          <li>2026/02/28<a href="/articles/new">新文章</a></li>""")
        self.assertEqual(rows[0]["highlight"], "新文章")
        rows = scrape("ai-music", '<h3>Music</h3>Meet up <a href="https://test.org">Visit community ↗</a>')
        self.assertEqual(rows[0]["highlight"], "Music")
        rows = scrape("hust-mse", """
          <li><a href="/info/1107/100.htm">企业签约</a>2026-01-01</li>
          <li><a href="/info/1107/101.htm">具身智能</a>2026-01-02</li>""")
        self.assertEqual([r["published_at"][:10] for r in rows], ["2026-01-02"])
        body = '<li>08 2026-07<a href="../info/1069/10333.htm">光电信息大讲堂</a></li>'
        self.assertEqual(scrape("hust-oei", body)[0]["published_at"][:10], "2026-07-08")

    def test_registration_and_boundaries(self):
        self.assertTrue(catalog.DEFAULTS <= set(catalog.CATALOG))
        addresses = [url for _, _, url, _ in catalog.CATALOG.values()]
        self.assertEqual(len(addresses), len(set(addresses)))
        self.assertTrue(all(url.startswith("https://") for url in addresses))
        with self.assertRaises(ValueError):
            catalog.fetch_extra("https://unknown.invalid", "index", "Test", "open")
        with self.assertRaises(ValueError):
            catalog._SameSiteRedirect().redirect_request(
                Request(addresses[0]), None, 302, "", {}, "https://other.invalid"
            )

    def test_portfolio_and_launches(self):
        rows = scrape("conviction", """
            <h2>Portfolio</h2>
            <li><a href="https://example.org/">Example</a>
                <a href="https://founder.example/">Founder</a></li>
            <a href="javascript:void(0)">Skip</a>
            <h2>News</h2><a href="/launches/team">Team launch</a>
            <a href="https://another.example/">Off-topic</a>""")
        self.assertEqual([r["highlight"] for r in rows], ["Example", "Team launch"])
        self.assertEqual(rows[0]["published_at"], "")

    def test_blog_archive_fallback_and_podcast(self):
        body = '<h2>2026</h2>12-01 <a href="/Blog/ai/first">第一篇</a>'
        self.assertEqual(scrape("gaocegege", ["<broken>", body])[0]["published_at"][:10], "2026-12-01")
        rows = scrape("mloops", '<a href="/episode/abcd">E01</a><a href="/podcast/other">其它</a>')
        self.assertEqual([r["highlight"] for r in rows], ["E01"])

    def test_public_forum(self):
        rows = scrape("1point3acres", """
          <a href="/bbs/thread-101-1-1.html">海外实习经验总结</a>
          <a href="/bbs/thread-101-1-1.html">3小时前</a>
          隐藏置顶<a href="/bbs/thread-102-1-1.html">版面发帖须知</a>
          <a href="//other.example/bbs/thread-103-1-1.html">海外实习经验总结</a>""")
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]["source_url"].endswith("thread-101-1-1.html"))

    def test_hust_dates(self):
        body = '<li><div>6</div><div>2026-05</div><a href="#"><img></a>' + " " * 300 + \
               '<a href="../info/1077/4818.htm">具身智能论坛</a></li>'
        self.assertEqual(scrape("hust-sse", body)[0]["published_at"][:10], "2026-05-06")
        body = '<li><a href="../info/1021/5998.htm" title="哲学讲座">哲学...</a><div>2026-12-22</div></li>'
        row = scrape("hust-phil", body)[0]
        self.assertEqual((row["highlight"], row["published_at"][:10]), ("哲学讲座", "2026-12-22"))

    def test_json_feed(self):
        body = {"items": [
            {"title": "Hello", "content_html": "<script>evil()</script>Hi", "url": "https://v2ex.com/t/42"},
            {"title": "No", "url": "https://other.example/t/42"},
        ]}
        self.assertEqual([r["content"] for r in scrape("v2ex-create", body)], ["Hi"])

    def test_hf_and_projects(self):
        body = json.dumps([{"paper": {"id": "2601.10000", "title": "Paper", "summary": "Abstract"}}])
        self.assertEqual(scrape("hf-papers", body)[0]["content"], "Abstract")
        body = json.dumps([{"id": "RoboColosseum/Test"}])
        self.assertIn("datasets/", scrape("robocolosseum", body)[0]["source_url"])
        projects = {"items": [{"full_name": "org/test"}, {"full_name": "org/fork", "fork": True}]}
        self.assertEqual([r["source_url"] for r in scrape("projects", projects)], ["https://github.com/org/test"])

    def test_arxiv_priority_and_limit(self):
        titles = [f"Other {i}" for i in range(14)] + ["Robotics"]
        body = "<rss>" + "".join(f"<item><title>{t}</title><link>https://arxiv.org/abs/{i}</link></item>"
                                 for i, t in enumerate(titles)) + "</rss>"
        rows = scrape("arxiv-ro", body)
        self.assertEqual((len(rows), rows[0]["highlight"]), (12, "Robotics"))

    def test_audio_enclosure(self):
        body = """<rss><item><title>Test</title><enclosure url="https://cdn.example/episode.mp3"/>
                  <pubDate>Tue, 22 Dec 2026 11:00:00 -0000</pubDate></item></rss>"""
        row = scrape("no-priors", body)[0]
        self.assertEqual(row["published_at"][:10], "2026-12-22")
        with self.assertRaises(ValueError):
            scrape("no-priors", "<!DOCTYPE rss>" + body)


if __name__ == "__main__":
    unittest.main()
