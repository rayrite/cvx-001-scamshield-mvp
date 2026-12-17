"""Makes ``e2e`` a package so its ``conftest.py`` does not collide with ``tests/conftest.py``.

Without this, pytest imports both under the module name ``conftest``, and the
tests that do ``from conftest import wait`` would find the e2e one instead.
"""
