from setuptools import setup, find_packages

setup(
    name="pm-shared",
    version="0.1.0",
    packages=find_packages(),
    install_requires=[
        "sqlalchemy>=2.0",
        "psycopg2-binary",
        "pydantic>=2.0",
    ],
)
